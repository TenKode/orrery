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

local MODULES = {
	{ "sched      fair-share scheduler", 160 },
	{ "ecc        memory scrubber", 120 },
	{ "tape       3 drives, retension daemon", 210 },
	{ "disk       14 x 2 TB mirror set", 260 },
	{ "clk        hydrogen maser reference", 140 },
	{ "clk2d      secondary reference", 420, "DISCARD" },
	{ "crypt      Q4 channel cipher", 180 },
	{ "lnk        terminal multiplexer T-01..T-14", 150 },
	{ "ledgerd    archive /ledger", 300 },
	{ "axiomd     audit and access control", 220 },
	{ "sightrecv  station uplink KV HL TR MB OS VN RD EK", 340 },
	{ "klogd      kernel message buffer", 90 },
}

local function fingerprint(seed: string): string
	local h1, h2 = Util.fnv1a(seed .. ":a"), Util.fnv1a(seed .. ":b")
	local hex = string.format("%08X%08X", h1, h2)
	return (string.gsub(hex, "(%x%x%x%x)", "%1:"):sub(1, -2))
end

-- The boot sequence and banner shown when the link opens. Lines carry `at` (ms from the start)
-- so the client can play them in time; any key skips to the end.
function Session:greeting()
	local s = self.s
	local lines = {}
	local t = 0
	local function out(text, tone, gap)
		t += gap or 0
		table.insert(lines, { text = text, tone = tone or "normal", at = t })
	end
	local function status(label, result, dur, tone)
		t += dur
		table.insert(lines, { text = Util.padEnd(label, 58, ".") .. " " .. result, tone = tone or "normal", at = t })
	end
	local fullBoot = self.firstLink or s.session <= 1
	if fullBoot then
		out("ORRERY ROM 4.11   (C) 1983 OFFICE OF QUIET CONTINUITY / FOUNDRY", "hi")
		status("POST  cpu0..cpu15  ARGUS-Q4 3.2 GHz", "OK", 600)
		status("POST  memory controller, 8 banks", "OK", 300)
		for bank = 0, 7 do
			out(string.format("  bank %d  0x%09X  %s  8192 MiB OK", bank, bank * 0x200000000, string.rep("█", 24)), "dim", 280)
		end
		out("loading ORRERY/K 7.3.1-q4 (build 1983.311.0442)", "hi", 300)
		for _, m in ipairs(MODULES) do
			status("  mod " .. m[1], m[3] or "OK", m[2], m[3] and "warn" or "normal")
			if m[3] then
				out("  w̵a̵r̵d̵e̵n̵: you are early", "crit", 60)
				out("  clk2d: sample ahead of master by 11.040 s, discarded", "dim", 120)
			end
		end
		out("crypt: establishing channel T-11 <-> ORRERY-1", "hi", 300)
		out("  host fingerprint  " .. fingerprint(s.operator .. ":host"), "dim", 700)
		out("  t11 fingerprint   " .. fingerprint(s.operator .. ":t11:" .. s.session), "dim", 700)
		status("crypt: channel keyed, forward secrecy on", "OK", 500)
		out("auth: operator identification", "hi", 400)
		out("  operator  " .. s.operator, "hi", 900)
		out("  print     " .. fingerprint(s.operator .. ":print"), "dim", 600)
		out("  IDENTITY ACCEPTED", "hi", 900)
		status("clearance: verifying against AXIOM register", "VERIFIED", 700)
		out("  [ " .. Data.lvl(s.clearance) .. " ]", "hi", 300)
		status("link: ORRERY-1 central mainframe", "CONNECTED", 900)
	else
		out("ORRERY ROM 4.11 · warm start", "dim")
		status("kernel ORRERY/K 7.3.1-q4 resident", "OK", 300)
		status("crypt: channel T-11 <-> ORRERY-1", "KEYED", 450)
		status("auth: " .. s.operator .. ", session " .. string.format("%03d", s.session), "ACCEPTED", 500)
		out("clearance: " .. Data.lvl(s.clearance), "hi", 300)
	end
	out("", "normal", 300)
	if self.firstLink then
		out("new operator enrolled: " .. s.operator, "warn")
		out("first contact recorded at " .. Util.stamp(s.firstContact) .. " Z", "dim")
		out("")
	end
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
