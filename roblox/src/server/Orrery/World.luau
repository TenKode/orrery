--!nocheck
-- The living world: notices, mail (staff, story, WARDEN), live operations, events, incident
-- reports and intercepts. Ported from the web build's events/ops/world/incidents subsystems.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)
local Ciphers = require(script.Parent.Ciphers)
local Procs = require(script.Parent.Procs)
local Net = require(script.Parent.Net)

local World = {}

local W = Data.world
local topo = Data.topo
local TICK_MS = Data.TICK_MS
local hms = Util.hms

local MAJOR_GAP = 960
local MAJOR = { instability = true, breach = true, intruder = true, lockdown = true }
local FREQS = { "4.100", "4.625", "6.840", "11.040", "3.188" }
local FIRST_TRANSMISSION = 960
local INTRUDER_DELAY_MS = 5 * 60000
local WARDEN_GAP_MS = 10 * 60000
local BACKGROUND_MEAN = 630
local WARDEN_REPLY_MS = 15000
World.HINT_REVIEW_TICKS = 40
World.REPLY_MAX = 600
local SENT_KEEP = 3 -- replies remembered per story message
World.OLDEST_LACUNA = "PRC-1986-0007"

local LORE_STATIONS = {}
for _, id in ipairs({ "SIGHT-KV", "SIGHT-HL", "SIGHT-TR", "SIGHT-MB" }) do
	table.insert(LORE_STATIONS, Data.nodeIndex(id))
end

local function nodeId(i)
	return i and topo.nodes[i] and topo.nodes[i].id or "?"
end
World.nodeId = nodeId

-- ---------------------------------------------------------------- codes and numbers

-- The lockdown override for this operator's world. It is printed nowhere except one intercept.
function World.overrideCode(seed: number): string
	local h = Util.fnv1a("override:" .. seed)
	local letters = "ACDEFHJKLMNPRTUVWXY"
	local ai = h % #letters + 1
	local bi = bit32.rshift(h, 7) % #letters + 1
	local n = (bit32.rshift(h, 13) % 9000) + 1000
	return string.sub(letters, ai, ai) .. string.sub(letters, bi, bi) .. "-" .. n
end

function World.caseNumber(prefix: string, seed: number, n: number, time: number): string
	local base = prefix == "INC" and 180 + (bit32.rshift(seed, 4) % 140) or 420 + (bit32.rshift(seed, 9) % 200)
	return string.format("%s-%d-%04d", prefix, Util.year(time), base + n)
end

-- ---------------------------------------------------------------- notices and mail

-- A notice is pushed to the operator's terminal as a status line.
function World.notify(s, level: string, text: string)
	local w = s.world
	w.noticeSeq += 1
	table.insert(w.notices, { seq = w.noticeSeq, time = s.time, level = level, text = text })
	if #w.notices > 40 then
		table.remove(w.notices, 1)
	end
end
local notify = World.notify

function World.deliver(s, E, m, quiet: boolean?)
	local w = s.world
	w.mailSeq += 1
	local time = m.time or s.time
	local mail = {
		id = m.key and ("m:" .. m.key) or ("m" .. w.mailSeq),
		time = time,
		stamp = m.stamp or time,
		from = m.from,
		to = m.to,
		subject = m.subject,
		body = m.body,
		kind = m.kind,
		direct = m.direct,
	}
	table.insert(w.mail, mail)
	if #w.mail > 120 then
		table.remove(w.mail, 1)
	end
	if not quiet and m.direct then
		local who = m.kind == "warden" and "an unregistered sender" or Data.personName(m.from)
		notify(s, m.kind == "warden" and "warn" or "info", "mail from " .. who .. ": " .. m.subject .. "  (mail " .. World.mailHandle(mail) .. ")")
		E.log(s, "maild", "delivered " .. mail.id .. " to " .. s.operator .. (m.kind == "warden" and " (no route recorded)" or ""), m.kind == "warden" and "warn" or "info")
	end
	return mail
end

function World.mailHandle(m): string
	if Util.startsWith(m.id, "m:") then
		return string.sub(m.id, 3)
	end
	return string.sub(m.id, 2)
end

function World.sender(m): string
	if m.kind == "warden" then
		return "(no sender)"
	end
	local p = Data.person(m.from)
	return p and p.name or string.upper(m.from)
end

-- Story mail is recorded in flags as mail:<key>@<time>.
function World.storyTime(s, key: string): number?
	local prefix = "mail:" .. key .. "@"
	for _, f in ipairs(s.flags) do
		if Util.startsWith(f, prefix) then
			return tonumber(string.sub(f, #prefix + 1))
		end
	end
	return nil
end
local storyTime = World.storyTime

local STORY_MAIL = {
	{
		key = "welcome",
		from = "plaszlo",
		subject = "T-11 assignment",
		kind = "staff",
		body = function(op)
			return op
				.. ",\n\nYou are assigned terminal T-11, sublevel B4. Your predecessor's material has been removed, as is usual. If you find anything that was missed, read it and report it; do not delete it.\n\nThe operations board ('ops') shows what the departments are doing. You are not expected to act on it. You are expected to know it.\n\nP. Laszlo\nSecretariat"
		end,
	},
}
for i, m in ipairs(W.wardenMail) do
	table.insert(STORY_MAIL, {
		key = "warden" .. (i - 1),
		from = "warden",
		subject = m.subject,
		kind = "warden",
		ahead = 11040,
		body = function(op)
			return Util.replaceAll(m.body, "{operator}", op)
		end,
	})
end
table.insert(STORY_MAIL, {
	key = "mail-self",
	from = "self",
	subject = "do not open the next one",
	kind = "system",
	body = function(op)
		return op .. ",\n\nYou wrote this. You do not remember writing it yet.\n\n" .. op
	end,
})
World.STORY_MAIL = STORY_MAIL

function World.sendStory(s, E, key: string)
	if storyTime(s, key) then
		return
	end
	local sm = Util.find(STORY_MAIL, function(m)
		return m.key == key
	end)
	if not sm then
		return
	end
	local from = sm.from == "self" and string.lower(s.operator) or sm.from
	World.deliver(s, E, {
		key = key,
		from = from,
		to = string.lower(s.operator),
		subject = sm.subject,
		body = sm.body(s.operator),
		kind = sm.kind,
		direct = true,
		stamp = s.time + (sm.ahead or 0),
	})
	E.addFlag(s, "mail:" .. key .. "@" .. s.time)
end

-- Story mail already delivered in earlier sessions, rebuilt from flags.
local function restoreStoryMail(s)
	local mail = {}
	local op = string.lower(s.operator)
	for _, sm in ipairs(STORY_MAIL) do
		local t = storyTime(s, sm.key)
		if t then
			table.insert(mail, {
				id = "m:" .. sm.key,
				time = t,
				stamp = t + (sm.ahead or 0),
				from = sm.from == "self" and op or sm.from,
				to = op,
				subject = sm.subject,
				body = sm.body(s.operator),
				kind = sm.kind,
				direct = true,
			})
		end
	end
	-- Replies the operator sent, kept in flags as sent:<handle>:<time>:<text>.
	for _, f in ipairs(s.flags) do
		local handle, t, text = string.match(f, "^sent:([^:]+):(%d+):(.*)$")
		if handle then
			local orig = Util.find(mail, function(m)
				return World.mailHandle(m) == handle
			end)
			local subject = orig and orig.subject or handle
			table.insert(mail, {
				id = "m:sent-" .. handle,
				time = tonumber(t),
				stamp = tonumber(t),
				from = op,
				to = orig and (orig.kind == "warden" and "UNREG-0" or orig.from) or "?",
				subject = Util.startsWith(subject, "Re: ") and subject or "Re: " .. subject,
				body = text,
				kind = "sent",
				direct = false,
			})
		end
	end
	table.sort(mail, function(a, b)
		return a.time < b.time
	end)
	return mail
end

-- A per-session order for background mail; replies always follow what they answer.
local function staffOrder(seed: number, session: number)
	local rng = Util.Rng(bit32.bxor(seed, Util.imul(session, 0x9e3779b1)))
	local threads = {}
	for i, m in ipairs(W.staffMail) do
		if Util.startsWith(m.subject, "Re: ") and #threads > 0 then
			table.insert(threads[#threads], i)
		else
			table.insert(threads, { i })
		end
	end
	for i = #threads, 2, -1 do
		local j = math.floor(rng:next() * i) + 1
		threads[i], threads[j] = threads[j], threads[i]
	end
	local out = {}
	for _, th in ipairs(threads) do
		for _, i in ipairs(th) do
			table.insert(out, i)
		end
	end
	return out
end

-- ---------------------------------------------------------------- operations

local OP_PHASES = { "PLANNING", "STAGING", "ACTIVE", "EXTRACTION", "CLOSED" }
local PHASE_TICKS = {
	PLANNING = { 480, 1200 },
	STAGING = { 480, 960 },
	ACTIVE = { 720, 1440 },
	EXTRACTION = { 240, 720 },
	CLOSED = { 360, 600 },
}
local CHATTER = 1 / 300

local function phaseIndex(p)
	return table.find(OP_PHASES, p) or 1
end

local function fill(text: string, op, rng, time: number): string
	text = Util.replaceAll(text, "{node}", nodeId(op.node))
	text = Util.replaceAll(text, "{zone}", string.format("grid %.1f/%.1f", op.lat, op.lon))
	if string.find(text, "{weather}", 1, true) then
		text = Util.replaceAll(text, "{weather}", rng:pick(W.weather))
	end
	if string.find(text, "{n}", 1, true) then
		text = Util.replaceAll(text, "{n}", tostring(rng:int(4, 40)))
	end
	text = Util.replaceAll(text, "{time}", hms(time))
	return text
end

local function leadFor(t, rng)
	local staff = Util.filter(W.personnel, function(p)
		return p.dept == t.dept
	end)
	if #staff > 1 then
		local rest = table.move(staff, 2, #staff, 1, {})
		return rng:pick(rest).id
	end
	return rng:pick(staff).id
end

local function newOperation(id, rng, tick, time, used, sites, phase)
	phase = phase or "PLANNING"
	local t = rng:pick(W.opTemplates)
	local free = Util.filter(W.codenames, function(c)
		return not used[c]
	end)
	local codename = rng:pick(#free > 0 and free or W.codenames)
	local cands = Util.filter(topo.nodes, function(n)
		return table.find(t.at, n.kind) ~= nil and n.kind ~= "unknown"
	end)
	local freeSites = Util.filter(cands, function(n)
		return not sites[n.index]
	end)
	local site = rng:pick(#freeSites > 0 and freeSites or cands)
	local bearing = rng:next() * math.pi * 2
	local dist = (t.radius * (0.2 + rng:next() * 0.5)) / 111
	local lat = Util.clamp(site.lat + math.sin(bearing) * dist, -80, 80)
	local lon = site.lon + (math.cos(bearing) * dist) / math.max(0.2, math.cos(site.lat * math.pi / 180))
	local range = PHASE_TICKS[phase]
	local pos = { node = site.index, lat = lat, lon = lon }
	local k = phaseIndex(phase) - 1
	local done = math.min(#t.objectives, math.floor((#t.objectives * math.max(0, k - 1)) / 3 + 0.5))
	local objectives = {}
	for i, o in ipairs(t.objectives) do
		objectives[i] = { text = fill(o, pos, rng, time), done = i <= done }
	end
	return {
		id = id,
		codename = codename,
		dept = t.dept,
		summary = fill(t.summary, pos, rng, time),
		node = site.index,
		lat = lat,
		lon = lon,
		radiusKm = t.radius,
		phase = phase,
		phaseSince = tick - (phase == "PLANNING" and 0 or rng:int(0, range[1])),
		phaseEnds = tick + rng:int(phase == "PLANNING" and range[1] or 60, range[2]),
		objectives = objectives,
		comms = {},
		lead = leadFor(t, rng),
		cut = false,
		compromised = false,
	}
end

local function say(op, time, from, text)
	table.insert(op.comms, { time = time, from = from, text = text })
	if #op.comms > 30 then
		table.remove(op.comms, 1)
	end
end

local function initialOps(seed, rng, origin)
	local count = 5 + rng:int(0, 2)
	local ops, used, sites = {}, {}, {}
	local base = 300 + (seed % 400)
	for i = 0, count - 1 do
		local phase = rng:pick({ "PLANNING", "STAGING", "ACTIVE", "ACTIVE", "EXTRACTION" })
		local op = newOperation(base + i, rng, 0, origin, used, sites, phase)
		local lines = W.opComms[phase]
		local back = 1 + rng:int(0, 2)
		for j = back, 1, -1 do
			say(op, origin - j * rng:int(40, 300) * 1000, op.lead, fill(rng:pick(lines), op, rng, origin))
		end
		used[op.codename] = true
		sites[op.node] = true
		table.insert(ops, op)
	end
	return ops, base + count
end

local function truncate(text, rng)
	local at = math.max(6, math.floor(#text * (0.3 + rng:next() * 0.4)))
	return string.sub(text, 1, at)
end

local function advance(s, E, op, rng)
	if op.phase == "CLOSED" then
		return
	end
	local nextPhase = OP_PHASES[phaseIndex(op.phase) + 1] or "CLOSED"
	local range = PHASE_TICKS[nextPhase]
	local n = #op.objectives
	local target
	if op.compromised then
		target = #Util.filter(op.objectives, function(o)
			return o.done
		end)
	elseif nextPhase == "CLOSED" then
		target = n
	else
		target = math.floor((n * (phaseIndex(nextPhase) - 2)) / 3 + 0.5)
	end
	for i, o in ipairs(op.objectives) do
		if i <= target then
			o.done = true
		end
	end
	local line = (op.compromised and nextPhase == "CLOSED") and "closed early. Site compromised; findings incomplete"
		or fill(rng:pick(W.opComms[nextPhase]), op, rng, s.time)
	local from = op.phase
	op.phase = nextPhase
	op.phaseSince = s.tick
	op.phaseEnds = s.tick + rng:int(range[1], range[2])
	if not op.cut then
		say(op, s.time, op.lead, line)
	end
	if nextPhase == "ACTIVE" then
		notify(s, "info", op.codename .. ": team active at " .. nodeId(op.node))
	elseif nextPhase == "CLOSED" then
		notify(s, "info", op.codename .. ": operation closed")
	end
	E.log(s, "opsd", op.codename .. " " .. from .. " -> " .. nextPhase)
end

local function tickOps(s, E, rng)
	local w = s.world
	for _, op in ipairs(w.ops) do
		if op.phase ~= "CLOSED" and not op.cut and rng:chance(CHATTER) then
			local last = op.comms[#op.comms]
			local lines = Util.filter(W.opComms[op.phase], function(l)
				return not last or not Util.startsWith(last.text, string.sub(l, 1, 12))
			end)
			if #lines > 0 then
				say(op, s.time, op.lead, fill(rng:pick(lines), op, rng, s.time))
			end
		end
		if s.tick >= op.phaseEnds then
			advance(s, E, op, rng)
		end
	end
	for i = #w.ops, 1, -1 do
		local op = w.ops[i]
		if op.phase == "CLOSED" and s.tick >= op.phaseEnds then
			table.remove(w.ops, i)
		end
	end
	local live = #Util.filter(w.ops, function(o)
		return o.phase ~= "CLOSED"
	end)
	if #w.ops < 8 and (live < 5 or rng:chance(1 / 2400)) then
		local used, sites = {}, {}
		for _, o in ipairs(w.ops) do
			used[o.codename] = true
			sites[o.node] = true
		end
		local op = newOperation(w.opSeq, rng, s.tick, s.time, used, sites)
		w.opSeq += 1
		local head = Util.find(W.personnel, function(p)
			return p.dept == op.dept
		end)
		say(op, s.time, head and head.id or op.lead, "tasked: " .. op.summary)
		table.insert(w.ops, op)
		E.log(s, "opsd", "operation " .. op.codename .. " opened by " .. op.dept)
	end
end

local function compromiseNear(s, node)
	local near = { [node] = true }
	for _, li in ipairs(topo.adj[node]) do
		local l = topo.links[li]
		near[l.a == node and l.b or l.a] = true
	end
	local hit = {}
	for _, op in ipairs(s.world.ops) do
		if near[op.node] and op.phase ~= "CLOSED" and op.phase ~= "EXTRACTION" and not op.compromised then
			table.insert(hit, op.codename)
			op.compromised = true
			op.phase = "EXTRACTION"
			op.phaseSince = s.tick
			op.phaseEnds = s.tick + 240
			say(op, s.time, "ecastellan", "ordered out: foreign traffic at the site. Leave the kit.")
		end
	end
	return hit
end

-- ---------------------------------------------------------------- incidents

local INCIDENT_TITLES = {
	transmission = "Unscheduled transmission received",
	instability = "Memory fault and retry storm on ORRERY-1",
	breach = "Foreign traffic on the ORRERY network",
	intruder = "Unauthorised session on T-11",
	comms = "Loss of field communications",
	lockdown = "AXIOM lockdown of ORRERY-1",
	["unknown-node"] = "Traffic from an unregistered node",
	unseal = "Material released above clearance",
	anomaly = "Unclassified anomaly",
}

local HISTORY = {
	{
		kind = "instability",
		lines = { "ecc: bank 5 uncorrectable error rate above threshold", "ecc_retry started by kernel", "integrity fell to 88.4%", "ecc_retry terminated by REYES" },
		outcome = "Resolved by operator. Bank 5 mapped out pending replacement.",
		clearance = 1,
		hoursAgo = { 30, 90 },
	},
	{
		kind = "comms",
		lines = { "microwave hop CHR-BASE-N to relay lost", "field team on WINTER NAVE out of contact", "link restored after 212 s" },
		outcome = "Restored without intervention. Weather.",
		clearance = 1,
		hoursAgo = { 6, 28 },
	},
	{
		kind = "breach",
		lines = { "foreign traffic entering at a relay", "process 1nk0 observed, owner unknown", "relay isolated by AXIOM", "traffic ceased" },
		outcome = "Contained by isolation. Origin not established.",
		clearance = 2,
		hoursAgo = { 100, 300 },
	},
	{
		kind = "transmission",
		lines = { "carrier on 4.1 MHz at SIGHT-KV", "duration 71 s", "intercept filed with LEDGER" },
		outcome = "Filed. No modulation recovered.",
		clearance = 1,
		hoursAgo = { 2, 20 },
	},
}

local function historicalIncidents(seed, rng, origin)
	local picks = {}
	for _, h in ipairs(HISTORY) do
		table.insert(picks, { h = h, at = origin - rng:int(h.hoursAgo[1], h.hoursAgo[2]) * 3600000 - rng:int(0, 3599) * 1000 })
	end
	table.sort(picks, function(a, b)
		return a.at < b.at
	end)
	local out = {}
	for i, pk in ipairs(picks) do
		local t = pk.at
		local lines = {}
		for _, l in ipairs(pk.h.lines) do
			t += rng:int(20, 120) * 1000
			table.insert(lines, hms(t) .. " " .. l)
		end
		table.insert(out, {
			id = World.caseNumber("INC", seed, i, pk.at),
			kind = pk.h.kind,
			title = INCIDENT_TITLES[pk.h.kind],
			opened = pk.at,
			closed = t,
			outcome = pk.h.outcome,
			lines = lines,
			clearance = pk.h.clearance,
		})
	end
	return out
end

local function fileIncident(s, E, e, outcome, clearance)
	local w = s.world
	w.incSeq += 1
	local inc = {
		id = World.caseNumber("INC", s.seed, w.incSeq, e.startedAt),
		kind = e.kind,
		title = INCIDENT_TITLES[e.kind],
		opened = e.startedAt,
		closed = s.time,
		outcome = outcome,
		lines = table.clone(e.timeline),
		clearance = clearance or 1,
	}
	table.insert(w.incidents, inc)
	if #w.incidents > 60 then
		table.remove(w.incidents, 1)
	end
	notify(s, "info", inc.id .. " filed: " .. string.lower(inc.title) .. "  (archive read " .. inc.id .. ")")
	World.deliver(s, E, {
		from = "znoor",
		to = "all",
		subject = inc.id .. ": " .. inc.title,
		body = inc.title
			.. ".\n\nOpened "
			.. hms(inc.opened)
			.. " Z, closed "
			.. hms(inc.closed)
			.. " Z.\n\n"
			.. outcome
			.. "\n\nThe full timeline is in the archive under "
			.. inc.id
			.. ". Do not discuss it outside your department.\n\nZ. Noor\nAXIOM",
		kind = "incident",
		direct = false,
	}, true)
	return inc
end

-- ---------------------------------------------------------------- the world at link time

function World.empty(s, replay: number, absent: number)
	local rng = Util.Rng(bit32.bxor(s.seed, Util.imul(s.session + 1, 0x85ebca6b)))
	local origin = s.time
	local first = s.session <= 1
	local nextAt
	if absent > 0 then
		nextAt = -absent + rng:int(120, 480)
	elseif first then
		nextAt = 720 + rng:int(0, 240)
	else
		nextAt = rng:int(240, 600)
	end
	local w = {
		active = {},
		eventSeq = 0,
		nextAt = nextAt,
		lastMajor = -1000000,
		lockdowns = 0,
		incidents = {},
		intercepts = {},
		ops = {},
		opSeq = 0,
		mail = {},
		mailSeq = 0,
		read = {},
		staffNext = 1,
		staffOrder = staffOrder(s.seed, s.session),
		notices = {},
		noticeSeq = 0,
		incSeq = 0,
		intSeq = 0,
	}
	s.world = w
	w.mail = restoreStoryMail(s)
	for _, m in ipairs(w.mail) do
		if s.flagSet["read:mail:" .. string.sub(m.id, 3)] or m.kind == "sent" then
			w.read[m.id] = true
		end
	end
	w.ops, w.opSeq = initialOps(s.seed, rng, origin)
	w.incidents = historicalIncidents(s.seed, rng, origin)
	w.incSeq = #w.incidents
	return w
end

-- ---------------------------------------------------------------- events

local function reachable(s, kinds)
	local routing = Net.blockedOf(s)
	local tree = Net.treeFrom(topo.core, routing)
	local out = {}
	for _, n in ipairs(topo.nodes) do
		if table.find(kinds, n.kind) and not routing.nodes[n.index] and tree.cost[n.index] ~= math.huge then
			table.insert(out, n.index)
		end
	end
	return out
end

local function unsealCandidates(s)
	local out = {}
	for _, doc in ipairs(Data.documents) do
		if doc.clearance == s.clearance + 1 and not s.flagSet["unsealed:" .. doc.id] then
			table.insert(out, doc.id)
		end
	end
	return out
end

local function hasActive(s, kind)
	for _, e in ipairs(s.world.active) do
		if e.kind == kind then
			return e
		end
	end
	return nil
end
World.hasActive = hasActive

local function canStart(s, kind): boolean
	local w = s.world
	if hasActive(s, kind) then
		return false
	end
	if MAJOR[kind] then
		for _, e in ipairs(w.active) do
			if e.major then
				return false
			end
		end
		if s.tick - w.lastMajor < MAJOR_GAP then
			return false
		end
	end
	if kind == "lockdown" then
		return s.clearance >= 3 and w.lockdowns == 0
	elseif kind == "intruder" then
		return s.clearance >= 2
	elseif kind == "unseal" then
		return s.clearance >= 2 and #unsealCandidates(s) > 0
	elseif kind == "anomaly" then
		return Util.some(W.anomalies, function(a)
			return not s.flagSet["anomaly:" .. a]
		end)
	elseif kind == "comms" then
		return Util.some(w.ops, function(o)
			return not o.cut and (o.phase == "STAGING" or o.phase == "ACTIVE")
		end)
	end
	return true
end
World.canStart = canStart

local WEIGHTS = {
	{ "transmission", 5 },
	{ "comms", 4 },
	{ "instability", 2.5 },
	{ "breach", 2 },
	{ "unknown-node", 1.5 },
	{ "unseal", 1 },
	{ "intruder", 0.6 },
	{ "lockdown", 0.8 },
	{ "anomaly", 0.35 },
}

local function choose(s, rng)
	if rng:chance(0.3) then
		return nil
	end
	local ok, total = {}, 0
	for _, kw in ipairs(WEIGHTS) do
		if canStart(s, kw[1]) then
			table.insert(ok, kw)
			total += kw[2]
		end
	end
	local r = rng:next() * total
	for _, kw in ipairs(ok) do
		r -= kw[2]
		if r < 0 then
			return kw[1]
		end
	end
	return nil
end

local function note(s, e, text)
	table.insert(e.timeline, hms(s.time) .. " " .. text)
end

local function anomaly(s, E, a)
	if a == "echo-self" then
		E.log(s, "tty", "T-11: input echoed 11.040 s before keypress; buffer discarded", "warn")
	elseif a == "mail-self" then
		World.sendStory(s, E, "mail-self")
	elseif a == "clock-1983" then
		E.log(s, "clk2", "secondary reference reports 1983-10-14 02:51:06 Z; sample discarded", "warn")
		notify(s, "warn", "clk2: reference reports 1983-10-14 02:51:06 Z")
	elseif a == "ghost-login" then
		E.log(s, "login", "session T-11c opened for REYES (account retired 2026-11-02)", "warn")
	end
end

function World.startEvent(s, E, rng, kind: string): boolean
	local w = s.world
	local id = w.eventSeq + 1
	local e = { id = id, kind = kind, major = MAJOR[kind] == true, started = s.tick, startedAt = s.time, timeline = {} }
	if kind == "transmission" then
		local reach = reachable(s, { "station" })
		local live = Util.filter(LORE_STATIONS, function(i)
			return table.find(reach, i) ~= nil
		end)
		if #live == 0 then
			return false
		end
		e.node = rng:pick(live)
		e.subject = rng:pick(FREQS)
		e.ends = s.tick + rng:int(240, 480)
		note(s, e, "carrier detected at " .. nodeId(e.node) .. " on " .. e.subject .. " MHz")
		notify(s, "warn", nodeId(e.node) .. ": transmission on " .. e.subject .. " MHz")
		E.log(s, "sightrecv", nodeId(e.node) .. " reports carrier on " .. e.subject .. " MHz; recording", "warn")
	elseif kind == "instability" then
		e.pid = Procs.spawn(s, "ecc_retry")
		e.ends = s.tick + rng:int(480, 720)
		note(s, e, "ecc: bank 5 uncorrectable error rate above threshold")
		note(s, e, "ecc_retry started by kernel as pid " .. e.pid)
		notify(s, "warn", "ORRERY-1: memory fault, retry storm on bank 5 (see ps)")
		E.log(s, "ecc", "bank 5: uncorrectable error rate above threshold; entering retry", "crit")
	elseif kind == "breach" then
		local sites = reachable(s, { "relay", "base" })
		if #sites == 0 then
			return false
		end
		e.node = rng:pick(sites)
		e.pid = Procs.spawn(s, "1nk0")
		e.ends = s.tick + rng:int(600, 960)
		note(s, e, "foreign traffic entering at " .. nodeId(e.node))
		note(s, e, "process 1nk0 started as pid " .. e.pid .. ", owner unknown")
		notify(s, "crit", "BREACH: foreign traffic entering at " .. nodeId(e.node) .. ". kill 1nk0 or isolate the node")
		E.log(s, "netd", "foreign traffic at " .. nodeId(e.node) .. ": no registered source; routing to ORRERY-1", "crit")
		E.log(s, "axiomd", "breach declared; kill 1nk0 or isolate " .. nodeId(e.node), "crit")
		local hit = compromiseNear(s, e.node)
		if #hit > 0 then
			note(s, e, "field teams ordered out: " .. table.concat(hit, ", "))
		end
	elseif kind == "intruder" then
		e.subject = "T-11b"
		e.ends = s.tick + rng:int(240, 360)
		note(s, e, "session T-11b opened on T-11, no credential presented")
		notify(s, "crit", "second session open on T-11")
		E.log(s, "login", "session T-11b opened on T-11 (no credential presented)", "crit")
	elseif kind == "comms" then
		local cands = Util.filter(w.ops, function(o)
			return not o.cut and (o.phase == "STAGING" or o.phase == "ACTIVE")
		end)
		if #cands == 0 then
			return false
		end
		local op = rng:pick(cands)
		local links = table.clone(topo.adj[op.node])
		for i = #links, 2, -1 do
			local j = math.floor(rng:next() * i) + 1
			links[i], links[j] = links[j], links[i]
		end
		local cut = {}
		for i = 1, math.min(#links, 2 + rng:int(0, 1)) do
			table.insert(cut, links[i])
		end
		op.cut = true
		say(op, s.time, op.lead, truncate(fill(rng:pick(W.opComms[op.phase]), op, rng, s.time), rng))
		e.node = op.node
		e.op = op.id
		e.links = cut
		e.ends = s.tick + rng:int(240, 480)
		note(s, e, #cut .. " links at " .. nodeId(op.node) .. " lost carrier")
		note(s, e, op.codename .. " out of contact")
		notify(s, "warn", op.codename .. ": field comms lost near " .. nodeId(op.node))
		E.log(s, "netd", "carrier lost on " .. #cut .. " links at " .. nodeId(op.node), "warn")
	elseif kind == "lockdown" then
		if w.lockdowns > 0 then
			return false
		end
		w.lockdowns += 1
		e.ends = s.tick + 360
		note(s, e, "AXIOM lockdown declared on ORRERY-1")
		notify(s, "crit", "LOCKDOWN: AXIOM has suspended the terminal. override <code> required")
		E.log(s, "axiomd", "lockdown declared; programs suspended; enter override at T-11", "crit")
	elseif kind == "unknown-node" then
		local node = Util.find(topo.nodes, function(n)
			return n.kind == "unknown"
		end)
		if not node then
			return false
		end
		e.node = node.index
		e.ends = s.tick + rng:int(480, 960)
		note(s, e, "traffic from " .. node.id .. ", no commissioning record")
		notify(s, "warn", node.id .. ": unregistered node answering on the T-11 key")
		E.log(s, "netd", node.id .. " joined the routing table; no record of it", "warn")
	elseif kind == "unseal" then
		local docs = unsealCandidates(s)
		if #docs == 0 then
			return false
		end
		local doc = rng:pick(docs)
		E.addFlag(s, "unsealed:" .. doc)
		e.subject = doc
		e.ends = s.tick + 4
		note(s, e, doc .. " released to C" .. s.clearance .. " by LEDGER in error")
		notify(s, "warn", "LEDGER released " .. doc .. " to your clearance")
		E.log(s, "ledgerd", doc .. ": release level lowered to C" .. s.clearance .. "; reason field empty", "warn")
	elseif kind == "anomaly" then
		local left = Util.filter(W.anomalies, function(a)
			return not s.flagSet["anomaly:" .. a]
		end)
		if #left == 0 then
			return false
		end
		local a = rng:pick(left)
		E.addFlag(s, "anomaly:" .. a)
		e.subject = a
		e.ends = s.tick + (a == "ghost-login" and 160 or 4)
		anomaly(s, E, a)
	else
		return false
	end
	w.eventSeq = id
	if e.major then
		w.lastMajor = s.tick
	end
	table.insert(w.active, e)
	return true
end

-- ---------------------------------------------------------------- intercepts

local function intercept(s, E, rng, e)
	local w = s.world
	w.intSeq += 1
	local first = not s.flagSet["story:xmt"]
	local encs = s.clearance >= 2 and { "plain", "rot13", "base64", "morse" } or { "plain", "rot13" }
	local encoding = first and "plain" or rng:pick(encs)
	local pool = Util.filter(W.interceptTexts, function(t)
		return s.clearance >= 3 or not string.find(t, "{code}", 1, true)
	end)
	local auth = s.clearance >= 3 and not s.flagSet["story:authcode"]
	if auth then
		E.addFlag(s, "story:authcode")
	end
	local text
	if auth then
		text = Util.find(W.interceptTexts, function(t)
			return string.find(t, "{code}", 1, true) ~= nil
		end)
	end
	local plain = text or (first and W.interceptTexts[1] or rng:pick(pool))
	plain = Util.replaceAll(plain, "{code}", World.overrideCode(s.seed))
	plain = Util.replaceAll(plain, "{station}", nodeId(e.node))
	local ic = {
		id = World.caseNumber("INT", s.seed, w.intSeq, s.time),
		time = s.time,
		station = nodeId(e.node),
		freq = e.subject or "4.100",
		encoding = encoding,
		text = Ciphers.encode(plain, encoding),
	}
	table.insert(w.intercepts, ic)
	if #w.intercepts > 60 then
		table.remove(w.intercepts, 1)
	end
	return ic
end

-- ---------------------------------------------------------------- event progress

local function tickEvent(s, E, e, rng): boolean
	local over = s.tick >= e.ends
	local kind = e.kind
	if kind == "transmission" then
		if not over then
			return true
		end
		if not Procs.aliveNames(s).sightrecv then
			notify(s, "warn", "transmission at " .. nodeId(e.node) .. " ended; not recorded (sightrecv not running)")
			E.log(s, "sightrecv", "carrier lost; no receiver process to record it", "warn")
			return false
		end
		local ic = intercept(s, E, rng, e)
		notify(s, "info", ic.id .. " filed from " .. ic.station .. ", " .. (ic.encoding == "plain" and "plain text" or ("encoded (" .. ic.encoding .. ")")) .. "  (archive read " .. ic.id .. ")")
		E.log(s, "sightrecv", "carrier lost after " .. math.floor((s.tick - e.started) * TICK_MS / 1000 + 0.5) .. " s; " .. ic.id .. " filed")
		E.addFlag(s, "story:xmt")
		return false
	elseif kind == "instability" then
		if not Procs.alive(s, e.pid) then
			E.log(s, "ecc", "retry loop stopped; bank 5 mapped out", "warn")
			note(s, e, "ecc_retry terminated by " .. s.operator)
			fileIncident(s, E, e, "Resolved by operator " .. s.operator .. ". Bank 5 mapped out pending replacement.")
			notify(s, "info", "ORRERY-1: memory fault contained")
			return false
		end
		s.integrity = math.max(0, s.integrity - 0.018)
		if rng:chance(1 / 24) then
			E.log(s, "ecc", string.format("bank 5: retry %d failed at 0x%07x", rng:int(1000, 99999), rng:int(0, 0xfffffff)), "warn")
		end
		if not over then
			return true
		end
		Procs.reap(s, e.pid)
		E.log(s, "ecc", "retry budget exhausted; bank 5 mapped out by kernel", "warn")
		note(s, e, string.format("retry budget exhausted; integrity %.1f%%", s.integrity))
		fileIncident(s, E, e, "Ran its course. Integrity loss recorded against T-11 shift.")
		return false
	elseif kind == "breach" then
		local isolated = e.node and Net.isolatedSet(s)[e.node]
		if isolated or not Procs.alive(s, e.pid) then
			Procs.reap(s, e.pid)
			local how = isolated and (nodeId(e.node) .. " isolated by " .. s.operator) or ("1nk0 terminated by " .. s.operator)
			E.log(s, "axiomd", "breach contained: " .. how, "warn")
			E.addFlag(s, "contained:breach")
			notify(s, "info", "breach contained: " .. how)
			note(s, e, how)
			fileIncident(s, E, e, "Contained by operator " .. s.operator .. ". Origin not established.", 2)
			return false
		end
		s.integrity = math.max(0, s.integrity - 0.012)
		if rng:chance(1 / 40) then
			E.log(s, "netd", "foreign frames at " .. nodeId(e.node) .. ": " .. rng:int(40, 900) .. " in last interval", "crit")
		end
		if not over then
			return true
		end
		Procs.reap(s, e.pid)
		E.addFlag(s, "breach:uncontained")
		E.log(s, "axiomd", "foreign traffic at " .. nodeId(e.node) .. " stopped by itself; nothing was contained", "crit")
		note(s, e, "foreign traffic ceased without intervention")
		fileIncident(s, E, e, "Not contained. The traffic stopped when it chose to. Integrity loss recorded.", 2)
		return false
	elseif kind == "intruder" then
		if not over then
			if rng:chance(1 / 60) then
				E.log(s, "tty", "T-11b: " .. rng:pick({ "date", "clk2 -q", "cat /proc/clk2", "who" }), "warn")
			end
			return true
		end
		E.log(s, "login", "session T-11b closed", "warn")
		note(s, e, "session T-11b closed by its owner")
		fileIncident(s, E, e, "No credential, no origin. AXIOM is reviewing T-11.", 2)
		if storyTime(s, "warden0") then
			World.sendStory(s, E, "warden2")
		end
		E.addFlag(s, "story:intruder")
		return false
	elseif kind == "comms" then
		if not over then
			return true
		end
		local op = Util.find(s.world.ops, function(o)
			return o.id == e.op
		end)
		if op then
			op.cut = false
			say(op, s.time, op.lead, "comms restored after " .. math.floor((s.tick - e.started) * TICK_MS / 1000 + 0.5) .. " s; resending last")
		end
		E.log(s, "netd", "carrier restored at " .. nodeId(e.node))
		notify(s, "info", "field comms restored near " .. nodeId(e.node))
		return false
	elseif kind == "lockdown" then
		if not over then
			return true
		end
		s.integrity = math.max(0, s.integrity - 4)
		E.addFlag(s, "lockdown:expired")
		E.log(s, "axiomd", "lockdown lifted after review; no override was entered", "warn")
		notify(s, "warn", "lockdown lifted by AXIOM after review")
		note(s, e, "lockdown expired without override")
		fileIncident(s, E, e, "Lifted by AXIOM after review. Operator did not enter an override.", 3)
		return false
	elseif kind == "unknown-node" then
		if not over then
			return true
		end
		E.log(s, "netd", nodeId(e.node) .. " left the routing table")
		notify(s, "info", nodeId(e.node) .. " stopped answering")
		return false
	end
	return not over
end

-- Enters an override code at T-11. Returns whether a lockdown was lifted.
function World.enterOverride(s, E, code: string): boolean
	local e, i = Util.find(s.world.active, function(x)
		return x.kind == "lockdown"
	end)
	if not e then
		E.log(s, "axiomd", "override entered with no lockdown in effect; recorded", "warn")
		return false
	end
	if string.upper(Util.trim(code)) ~= World.overrideCode(s.seed) then
		E.log(s, "axiomd", "override rejected", "crit")
		note(s, e, "override rejected")
		return false
	end
	table.remove(s.world.active, i)
	E.addFlag(s, "lockdown:override")
	E.log(s, "axiomd", "lockdown lifted by override from T-11 (" .. s.operator .. ")", "warn")
	notify(s, "info", "lockdown lifted by override")
	note(s, e, "override accepted from T-11 (" .. s.operator .. ")")
	fileIncident(s, E, e, "Lifted by override from T-11. AXIOM would like to know where " .. s.operator .. " found the code.", 3)
	return true
end

-- ---------------------------------------------------------------- story beats

local function tickStory(s, E, rng)
	if s.tick <= 0 then
		return
	end
	local fs = s.flagSet
	if not storyTime(s, "welcome") and s.tick >= 20 then
		World.sendStory(s, E, "welcome")
	end
	if not fs["story:xmt"] and s.tick >= FIRST_TRANSMISSION and not hasActive(s, "transmission") then
		if World.startEvent(s, E, rng, "transmission") then
			E.log(s, "sightrecv", "priority: first carrier of this shift", "warn")
		end
	end
	if s.clearance >= 2 and not storyTime(s, "warden0") and s.tick % 120 == 0 then
		World.sendStory(s, E, "warden0")
	end
	local w0 = storyTime(s, "warden0")
	if w0 and not fs["story:intruder"] and s.time >= w0 + INTRUDER_DELAY_MS and canStart(s, "intruder") then
		World.startEvent(s, E, rng, "intruder")
	end
	if w0 and not storyTime(s, "warden1") and fs["read:mail:warden0"] and s.time >= w0 + WARDEN_GAP_MS and s.tick >= 240 then
		World.sendStory(s, E, "warden1")
	end
	if s.clearance >= 3 and not fs["story:authcode"] and s.tick >= 720 and s.tick % 120 == 0 and canStart(s, "transmission") then
		World.startEvent(s, E, rng, "transmission")
	end
	if s.clearance >= 3 and not fs["contained:breach"] and s.tick >= 960 and s.tick % 240 == 0 and canStart(s, "breach") then
		World.startEvent(s, E, rng, "breach")
	end
	local w2 = storyTime(s, "warden2")
	if w2 and not storyTime(s, "warden3") and fs["read:mail:warden2"] and s.time >= w2 + WARDEN_GAP_MS and s.net.prcCount >= 3 then
		World.sendStory(s, E, "warden3")
	end
end

local function tickBackgroundMail(s, E, rng)
	local w = s.world
	if w.staffNext > #w.staffOrder then
		return
	end
	if s.tick < 120 or not rng:chance(1 / BACKGROUND_MEAN) then
		return
	end
	local m = W.staffMail[w.staffOrder[w.staffNext]]
	w.staffNext += 1
	if not m then
		return
	end
	World.deliver(s, E, { from = m.from, to = m.to, subject = m.subject, body = m.body, kind = m.to == "all" and "notice" or "staff", direct = m.to == "all" }, m.to ~= "all")
end

function World.tick(s, E, rng)
	tickOps(s, E, rng)
	tickStory(s, E, rng)
	tickBackgroundMail(s, E, rng)
	local w = s.world
	for i = #w.active, 1, -1 do
		local e = w.active[i]
		if not tickEvent(s, E, e, rng) then
			-- tickEvent may already have removed it (override); remove by identity.
			local at = table.find(w.active, e)
			if at then
				table.remove(w.active, at)
			end
		end
	end
	if s.tick >= w.nextAt then
		w.nextAt = s.tick + rng:int(240, 720)
		local kind = choose(s, rng)
		if kind then
			World.startEvent(s, E, rng, kind)
		end
	end
end

-- ---------------------------------------------------------------- puzzles, replies, LACUNA

function World.solvePuzzle(s, E, id: string, attempt): boolean
	local p = Data.puzzleById(id)
	if not p or s.flagSet["solved:" .. id] then
		return false
	end
	if p.clearance > s.clearance then
		E.log(s, "axiomd", "decrypt refused: " .. s.operator .. " -> " .. p.file .. ", requires C" .. p.clearance, "warn")
		E.addFlag(s, "denied:decrypt:" .. id)
		return false
	end
	if not Ciphers.check(p, attempt) then
		E.log(s, "cryptd", p.file .. ": candidate rejected")
		return false
	end
	E.addFlag(s, "solved:" .. id)
	E.log(s, "cryptd", p.file .. ": plaintext recovered by " .. s.operator, "warn")
	return true
end

function World.takeHint(s, E, id: string): number
	local p = Data.puzzleById(id)
	if not p or p.clearance > s.clearance then
		return 0
	end
	if s.flagSet["hint:" .. id .. ":2"] then
		return 2
	end
	local n = s.flagSet["hint:" .. id .. ":1"] and 2 or 1
	E.addFlag(s, "hint:" .. id .. ":" .. n)
	E.log(s, "axiomd", "hint " .. n .. " issued to " .. s.operator .. " for " .. p.file .. "; noted for review")
	return n
end

function World.hintCount(s): number
	local n = 0
	for _, f in ipairs(s.flags) do
		if Util.startsWith(f, "hint:") then
			n += 1
		end
	end
	return n
end

local function keepSent(s, E, m, text: string, to: string)
	local handle = World.mailHandle(m)
	local mail = World.deliver(s, E, {
		key = "sent-" .. handle,
		from = string.lower(s.operator),
		to = to,
		subject = Util.startsWith(m.subject, "Re: ") and m.subject or ("Re: " .. m.subject),
		body = text,
		kind = "sent",
		direct = false,
	}, true)
	s.world.read[mail.id] = true
	-- Replies to story mail are remembered across sessions.
	if Util.startsWith(m.id, "m:") then
		-- Keep the last few per message so a player cannot grow the saved record without bound.
		local prefix = "sent:" .. handle .. ":"
		local mine = {}
		for idx, f in ipairs(s.flags) do
			if Util.startsWith(f, prefix) then
				table.insert(mine, idx)
			end
		end
		for k = #mine - SENT_KEEP + 1, 1, -1 do
			local f = table.remove(s.flags, mine[k])
			s.flagSet[f] = nil
		end
		E.addFlag(s, prefix .. s.time .. ":" .. text)
	end
	E.addFlag(s, "replied:" .. m.id)
end

-- Returns "warden" | "filed" | "refused".
function World.reply(s, E, id: string, text: string): string
	local m = Util.find(s.world.mail, function(x)
		return x.id == id
	end)
	local body = Util.trim(Util.cleanText(text, World.REPLY_MAX))
	if not m or body == "" or m.kind == "sent" then
		return "refused"
	end
	if m.kind ~= "warden" then
		keepSent(s, E, m, body, m.from)
		E.log(s, "maild", "reply from " .. s.operator .. " filed for " .. m.from .. "; no response expected")
		return "filed"
	end
	if s.clearance < 4 then
		E.log(s, "maild", "reply from " .. s.operator .. " undeliverable: sender has no route", "warn")
		return "refused"
	end
	keepSent(s, E, m, body, "UNREG-0")
	if s.flagSet["reply:warden"] then
		E.log(s, "maild", "reply from " .. s.operator .. " delivered to UNREG-0; no acknowledgement")
		return "filed"
	end
	E.addFlag(s, "reply:warden")
	E.addFlag(s, "reply:warden@" .. (s.time + WARDEN_REPLY_MS))
	E.log(s, "maild", "reply from " .. s.operator .. " delivered to UNREG-0 via the T-11 channel key", "warn")
	return "warden"
end

function World.tickReplies(s, E)
	if not s.flagSet["reply:warden"] or storyTime(s, "warden4") then
		return
	end
	local at = 0
	for _, f in ipairs(s.flags) do
		if Util.startsWith(f, "reply:warden@") then
			at = tonumber(string.sub(f, 14)) or 0
		end
	end
	if s.time >= at then
		World.sendStory(s, E, "warden4")
	end
end

function World.sendPrecursor(s, E, text: string): boolean
	if s.clearance < 5 or s.flagSet["lacuna:sent"] then
		return false
	end
	local clean = string.upper(text)
	clean = string.gsub(clean, "[^A-Z0-9 .,?'%-]", "")
	clean = string.gsub(clean, "%s+", " ")
	clean = string.sub(Util.trim(clean), 1, 80)
	if clean == "" then
		return false
	end
	E.addFlag(s, "lacuna:sent")
	E.addFlag(s, "lacuna:at:" .. s.time)
	E.addFlag(s, "lacuna:msg:" .. clean)
	E.log(s, "lacuna", "precursor composed at T-11; register " .. World.OLDEST_LACUNA .. " matched; lacuna closed", "warn")
	E.log(s, "clk2", "secondary reference agrees with master. first time since installation.", "warn")
	return true
end

local function flagValue(s, prefix)
	for _, f in ipairs(s.flags) do
		if Util.startsWith(f, prefix) then
			return string.sub(f, #prefix + 1)
		end
	end
	return nil
end

function World.lacunaMessage(s): string?
	return flagValue(s, "lacuna:msg:")
end

function World.lacunaTime(s): number?
	local v = flagValue(s, "lacuna:at:")
	return v and tonumber(v) or nil
end

return World
