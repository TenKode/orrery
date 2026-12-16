--!nocheck
-- One operator's link: the engine state, the shell's working directory and history, and the
-- notices waiting to be pushed to their screen. Free of Roblox services so it can be tested
-- with the stock Luau CLI; Main.server.luau wires it to players, remotes and DataStores.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)
local Engine = require(script.Parent.Engine)
local Shell = require(script.Parent.Shell)
local Vfs = require(script.Parent.Vfs)

local Session = {}
Session.__index = Session

local HISTORY_MAX = 200

-- record: persisted operator record (or nil to enrol); opts: { seedSource, now, absentMs, history }
function Session.new(record, opts)
	local self = setmetatable({}, Session)
	local now = opts.now or Util.nowMs()
	if not record or not Engine.validOperator(record.operator or "") then
		record = Engine.enrol(opts.seedSource or 1, now)
		self.firstLink = true
	end
	record = table.clone(record)
	record.flags = table.clone(record.flags or {})
	record.session = (record.session or 0) + 1
	local absentTicks = math.floor((opts.absentMs or 0) / Data.TICK_MS)
	self.s = Engine.new(record, now, absentTicks, opts.yield)
	self.vfs = Vfs.new(record.operator, record.firstContact, Shell.commandNames())
	self.cwd = self.vfs.home
	self.history = table.clone(opts.history or {})
	self.cols = 80
	self.noticeSeen = self.s.world.noticeSeq
	-- A returning operator hears what happened while they were away.
	if absentTicks * Data.TICK_MS >= 60000 then
		self.noticeSeen = math.max(0, self.noticeSeen - 1)
	end
	self.logSeen = self.s.logSeq
	self.lacunaOpen = false
	self.started = now
	return self
end

function Session:record()
	return Engine.record(self.s)
end

function Session:prompt(): string
	return string.lower(self.s.operator) .. "@T-11:" .. Vfs.tilde(self.cwd, self.vfs.home) .. "$"
end

-- Advances the simulation to real time. Returns the number of ticks run.
function Session:advance(now: number): number
	local due = math.floor((now - self.started) / Data.TICK_MS) - math.max(0, self.s.tick)
	due = math.min(due, 40) -- never more than 10 s in one frame
	if due > 0 then
		Engine.step(self.s, due)
	end
	return math.max(0, due)
end

-- Runs one command line. Returns { lines, effects, prompt }.
function Session:run(line: string)
	line = string.sub(tostring(line), 1, 512)
	line = string.gsub(line, "[%c]", " ")
	if Util.trim(line) ~= "" then
		table.insert(self.history, line)
		if #self.history > HISTORY_MAX then
			table.remove(self.history, 1)
		end
	end
	local env = { s = self.s, cwd = self.cwd, history = self.history, vfs = self.vfs, cols = self.cols }
	local r = Shell.execute(line, env)
	self.cwd = r.cwd
	local lines, effects = r.lines, {}
	for _, e in ipairs(r.effects) do
		if e.type == "run" then
			local sub = Shell.execute(e.line, { s = self.s, cwd = self.cwd, history = self.history, vfs = self.vfs, cols = self.cols })
			self.cwd = sub.cwd
			for _, l in ipairs(sub.lines) do
				table.insert(lines, l)
			end
		else
			if e.type == "lacuna" then
				self.lacunaOpen = true
				e.sent = Engine.World.lacunaMessage(self.s)
				e.operator = self.s.operator
			end
			table.insert(effects, e)
		end
	end
	return { lines = lines, effects = effects, prompt = self:prompt() }
end

function Session:complete(input: string)
	local env = { s = self.s, cwd = self.cwd, history = self.history, vfs = self.vfs, cols = self.cols }
	return Shell.complete(tostring(input), env)
end

-- The one line typed into LACUNA. Returns { ok, text } where text is what KV heard.
function Session:sendLacuna(text: string)
	if not self.lacunaOpen or self.s.clearance < 5 then
		return { ok = false }
	end
	Engine.dispatch(self.s, { type = "lacuna/send", text = tostring(text) })
	local sent = Engine.World.lacunaMessage(self.s)
	return { ok = sent ~= nil, text = sent }
end

function Session:closeLacuna()
	self.lacunaOpen = false
end

-- New notices since the last call, as terminal lines.
function Session:drainNotices()
	local out = {}
	for _, n in ipairs(self.s.world.notices) do
		if n.seq > self.noticeSeen then
			table.insert(out, { text = "[" .. Util.hms(n.time) .. "] " .. n.text, tone = n.level == "crit" and "crit" or n.level == "warn" and "warn" or "hi" })
		end
	end
	self.noticeSeen = self.s.world.noticeSeq
	return out
end

-- What the status bar shows.
function Session:status()
	local s = self.s
	local lockdown = Engine.World.hasActive(s, "lockdown") ~= nil
	local alert = false
	for _, e in ipairs(s.world.active) do
		if e.major then
			alert = true
		end
	end
	local unread = 0
	for _, m in ipairs(s.world.mail) do
		if m.direct and m.kind ~= "sent" and not s.world.read[m.id] then
			unread += 1
		end
	end
	return {
		operator = s.operator,
		clearance = s.clearance,
		clearanceName = Data.CLEARANCE_NAMES[s.clearance],
		time = s.time,
		integrity = math.floor(s.integrity * 100 + 0.5) / 100,
		load = math.floor(s.cpuLoad * 1000 + 0.5) / 10,
		unread = unread,
		alert = alert,
		lockdown = lockdown,
		review = s.review ~= nil,
		prompt = self:prompt(),
	}
end

-- The banner shown when the link opens.
function Session:greeting()
	local s = self.s
	local lines = {}
	local function out(text, tone)
		table.insert(lines, { text = text, tone = tone or "normal" })
	end
	out("ORRERY/K 7.3.1-q4  T-11 LINK ESTABLISHED", "hi")
	out("channel keyed. fingerprint " .. string.format("%08X", Util.fnv1a(s.operator .. ":" .. s.session)) .. " verified.", "dim")
	out("")
	if self.firstLink then
		out("new operator enrolled: " .. s.operator, "warn")
		out("first contact recorded at " .. Util.stamp(s.firstContact) .. " Z", "dim")
	else
		out("operator " .. s.operator .. ", session " .. string.format("%03d", s.session) .. ", " .. Data.lvl(s.clearance), "dim")
	end
	out("")
	local motd = self.vfs:lookup("/etc/motd", 5, s.flagSet)
	if motd.ok then
		for _, l in ipairs(Util.split(self.vfs:read(motd.node, {}), "\n")) do
			out(l)
		end
	end
	out("")
	return lines
end

return Session
