--!nocheck
-- The simulation for one operator: a fixed 250 ms tick over the network, processes, integrity,
-- kernel log, clearance reviews and the living world. Commands never change state directly;
-- they return intents, applied here with the same rules as the web build.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)
local Net = require(script.Parent.Net)
local Procs = require(script.Parent.Procs)
local World = require(script.Parent.World)

local Engine = {}
Engine.Net = Net
Engine.Procs = Procs
Engine.World = World

local TICK_MS = Data.TICK_MS
local PREROLL_TICKS = 240
local LOG_CAPACITY = 400

-- ---------------------------------------------------------------- state helpers

function Engine.addFlag(s, flag: string)
	if s.flagSet[flag] then
		return
	end
	s.flagSet[flag] = true
	table.insert(s.flags, flag)
	s.dirty = true
end

function Engine.hasFlag(s, flag: string): boolean
	return s.flagSet[flag] == true
end

function Engine.log(s, src: string, text: string, level: string?)
	s.logSeq += 1
	table.insert(s.log, { seq = s.logSeq, tick = s.tick, time = s.time, src = src, level = level or "info", text = text })
	if #s.log > LOG_CAPACITY * 2 then
		local keep = table.move(s.log, #s.log - LOG_CAPACITY + 1, #s.log, 1, {})
		s.log = keep
	end
end

-- ---------------------------------------------------------------- clearance

local function isMet(req, s): boolean
	if req.kind == "flag" then
		return s.flagSet[req.flag] == true
	end
	local n = 0
	for _, f in ipairs(s.flags) do
		if Util.startsWith(f, req.prefix) then
			n += 1
		end
	end
	return n >= req.n
end

-- { next, met, unmet } where met/unmet are nil when criteria are not published.
function Engine.standing(s)
	if s.clearance >= 5 then
		return { next = nil }
	end
	local nxt = s.clearance + 1
	local reqs = Data.requirements[tostring(nxt)] or Data.requirements[nxt]
	if not reqs then
		return { next = nxt }
	end
	local met, unmet = {}, {}
	for _, r in ipairs(reqs) do
		table.insert(isMet(r, s) and met or unmet, r)
	end
	return { next = nxt, met = met, unmet = unmet }
end

local function tickReview(s)
	local r = s.review
	if not r or s.tick < r.due then
		return
	end
	s.review = nil
	local st = Engine.standing(s)
	if st.next == r.level and st.unmet and #st.unmet == 0 then
		s.clearance = r.level
		s.dirty = true
		Engine.addFlag(s, "clearance:" .. r.level)
		Engine.log(s, "axiomd", "clearance review closed: " .. s.operator .. " granted " .. Data.lvl(r.level))
		World.notify(s, "crit", "AXIOM: clearance granted, " .. Data.lvl(r.level) .. ". run 'help' to see what opened.")
	else
		Engine.log(s, "axiomd", "clearance review closed: " .. s.operator .. " not granted", "warn")
		World.notify(s, "warn", "AXIOM: clearance review closed, not granted")
	end
end

-- ---------------------------------------------------------------- system

local function tickSystem(s)
	local dark = 0
	for _, st in ipairs(s.net.nodeStatus) do
		if st == "down" or st == "unreachable" then
			dark += 1
		end
	end
	local auditOffline = not Procs.aliveNames(s).axiomd
	local baseline = 96 + Util.fractal(s.seed, 980, 0) * 3 - dark * 0.6 - (auditOffline and 3 or 0)
	local pressure = math.max(0, s.cpuLoad - 0.55) * 0.02
	s.integrity = Util.clamp(s.integrity + (baseline - s.integrity) * 0.002 - pressure, 0, 100)
end

local function tickKernelLog(s)
	local rng = s.rng
	if rng:chance(1 / 9000) then
		Engine.log(s, "clk2", "secondary reference ahead of master by 11.040 s; sample discarded", "warn")
	end
	if not rng:chance(1 / 36) then
		return
	end
	local roll = rng:int(0, 7)
	if roll == 0 then
		Engine.log(s, "sched", string.format("cpu%d at %d%%, rebalanced %d tasks", rng:int(0, 15), math.floor(s.cpuLoad * 100 * (0.8 + rng:next() * 0.5)), rng:int(2, 19)))
	elseif roll == 1 then
		Engine.log(s, "kswapd0", "reclaimed " .. rng:int(64, 4096) .. " pages, " .. s.memUsedMiB .. "/" .. Data.MEM_TOTAL_MIB .. " MiB resident")
	elseif roll == 2 then
		Engine.log(s, "lnk0", string.format("carrier stable, skew %.2f us", rng:next() * 4))
	elseif roll == 3 then
		local drift = math.floor(((rng:next() + rng:next() + rng:next() + rng:next() - 2) * 1.732) * 16 + 0.5) / 10
		Engine.log(s, "clk", string.format("drift correction %s%.1f ms against master", drift < 0 and "-" or "+", math.abs(drift)))
	elseif roll == 4 then
		Engine.log(s, "ecc", string.format("bank %d: corrected single-bit error at 0x%07x", rng:int(0, 7), rng:int(0, 0xfffffff)))
	elseif roll == 5 then
		Engine.log(s, "axiomd", "audit sweep " .. rng:int(1000, 9999) .. " complete, 0 findings")
	elseif roll == 6 then
		Engine.log(s, "integ", string.format("integrity %.2f%%, parity ok", s.integrity))
	else
		Engine.log(s, "tape3", "retension cycle " .. rng:int(1, 40) .. "/40 ok")
	end
end

-- ---------------------------------------------------------------- lifecycle

-- record: { operator, seed, session, firstContact, clearance, flags }
-- absentTicks: missed time to replay before the link opens (capped at 30 minutes).
function Engine.new(record, now: number, absentTicks: number?, yieldFn)
	local absent = math.clamp(math.floor(absentTicks or 0), 0, Data.MAX_CATCHUP_TICKS)
	local replay = PREROLL_TICKS + absent
	local s = {
		tick = -replay,
		time = now - replay * TICK_MS,
		seed = record.seed,
		operator = record.operator,
		session = record.session,
		firstContact = record.firstContact,
		clearance = record.clearance,
		flags = {},
		flagSet = {},
		integrity = 97,
		cpuLoad = 0,
		memUsedMiB = 0,
		log = {},
		logSeq = 0,
		review = nil,
		rng = Util.Rng(bit32.bxor(record.seed, Util.imul(record.session, 0x2545f491))),
		dirty = false,
	}
	for _, f in ipairs(record.flags or {}) do
		if not s.flagSet[f] then
			s.flagSet[f] = true
			table.insert(s.flags, f)
		end
	end
	s.net = Net.empty()
	s.procs = Procs.initial(s.seed, s.flagSet)
	s.world = World.empty(s, replay, absent)
	-- Replay in slices so a long absence does not stall the server for other players.
	local left = replay
	while left > 0 do
		local n = math.min(left, 400)
		Engine.step(s, n)
		left -= n
		if yieldFn and left > 0 then
			yieldFn()
		end
	end
	if absent * TICK_MS >= 60000 then
		local min = math.floor(absent * TICK_MS / 60000 + 0.5)
		World.notify(s, "info", "link resumed after " .. min .. " min; ORRERY-1 kept running. 'ops' and 'klog' show what happened")
		Engine.log(s, "netd", "T-11 link resumed after " .. min .. " min unattended")
	end
	return s
end

function Engine.step(s, count: number)
	for _ = 1, count do
		s.tick += 1
		s.time += TICK_MS
		local alive = Procs.aliveNames(s)
		Net.tick(s, Engine, alive)
		Procs.tick(s, Engine)
		tickSystem(s)
		tickKernelLog(s)
		tickReview(s)
		World.tick(s, Engine, s.rng)
		World.tickReplies(s, Engine)
	end
end

-- Applies one intent from a command. Unknown intents are ignored.
function Engine.dispatch(s, intent)
	local t = intent.type
	if t == "flag" then
		Engine.addFlag(s, intent.flag)
	elseif t == "clearance/request" then
		if s.review then
			return
		end
		local st = Engine.standing(s)
		if not st.next or not st.unmet or #st.unmet > 0 then
			return
		end
		s.review = { level = st.next, due = s.tick + Data.reviewTicks + World.HINT_REVIEW_TICKS * World.hintCount(s) }
		Engine.log(s, "axiomd", "clearance review opened: " .. s.operator .. " for " .. Data.lvl(st.next))
	elseif t == "access/denied" then
		local flag = "denied:" .. intent.target
		local repeatAttempt = s.flagSet[flag] == true
		Engine.addFlag(s, flag)
		Engine.log(s, "axiomd", "access denied: " .. s.operator .. " -> " .. intent.target .. (repeatAttempt and " (repeat)" or ""), "warn")
	elseif t == "proc/kill" then
		Procs.kill(s, Engine, intent.pid)
	elseif t == "net/isolate" then
		local i = Data.nodeIndex(intent.node)
		local node = i and Data.topo.nodes[i]
		if not node or node.kind == "core" then
			return
		end
		if s.clearance < 2 then
			Engine.log(s, "axiomd", "isolate refused: " .. s.operator .. " -> " .. node.id .. ", requires C2 ASH", "warn")
			return
		end
		if s.flagSet["isolated:" .. node.id] then
			return
		end
		Engine.addFlag(s, "isolated:" .. node.id)
		Engine.log(s, "netd", node.id .. " isolated by " .. s.operator .. "; routes recomputed; this cannot be undone from T-11", "crit")
	elseif t == "net/connect" then
		local i = Data.nodeIndex(intent.node)
		if not i then
			return
		end
		Engine.log(s, "netd", "session T-11 -> " .. intent.node .. " opened by " .. s.operator)
		Engine.addFlag(s, "connect:" .. intent.node)
	elseif t == "override" then
		World.enterOverride(s, Engine, intent.code)
	elseif t == "mail/read" then
		if s.world.read[intent.id] then
			return
		end
		s.world.read[intent.id] = true
		if Util.startsWith(intent.id, "m:") then
			Engine.addFlag(s, "read:mail:" .. string.sub(intent.id, 3))
		end
	elseif t == "puzzle/solve" then
		World.solvePuzzle(s, Engine, intent.id, intent.attempt)
	elseif t == "puzzle/hint" then
		World.takeHint(s, Engine, intent.id)
	elseif t == "mail/reply" then
		World.reply(s, Engine, intent.id, intent.text)
	elseif t == "lacuna/send" then
		World.sendPrecursor(s, Engine, intent.text)
	elseif t == "event/force" then
		World.startEvent(s, Engine, s.rng, intent.kind)
	end
end

-- What persists between sessions.
function Engine.record(s)
	return {
		operator = s.operator,
		seed = s.seed,
		session = s.session,
		firstContact = s.firstContact,
		clearance = s.clearance,
		flags = table.clone(s.flags),
	}
end

-- ---------------------------------------------------------------- operator identity

local STATIONS = { "KV", "HL", "TR", "MB", "OS", "VN", "RD", "EK" }

local function mod97(digits: string): number
	local rem = 0
	for i = 1, #digits do
		rem = (rem * 10 + tonumber(string.sub(digits, i, i))) % 97
	end
	return rem
end

function Engine.checkDigits(station: string, cohort: number): number
	local letters = ""
	for i = 1, #station do
		letters ..= tostring(string.byte(station, i) - 55)
	end
	return 98 - mod97(letters .. string.format("%03d", cohort) .. "00")
end

function Engine.formatOperator(station: string, cohort: number): string
	return string.format("OQC-%s-%03d-%02d", station, cohort, Engine.checkDigits(station, cohort))
end

function Engine.validOperator(text: string): boolean
	local st, cohort, check = string.match(text, "^OQC%-(%u%u)%-(%d%d%d)%-(%d%d)$")
	if not st or not table.find(STATIONS, st) then
		return false
	end
	return Engine.checkDigits(st, tonumber(cohort)) == tonumber(check)
end

-- A fresh record. The seed comes from the player's UserId so a purge re-enrols differently.
function Engine.enrol(seedSource: number, now: number)
	local rng = Util.Rng(seedSource)
	local station = rng:pick(STATIONS)
	local cohort = rng:int(100, 999)
	return {
		operator = Engine.formatOperator(station, cohort),
		seed = rng:int(1, 2 ^ 31),
		session = 0,
		firstContact = now,
		clearance = 1,
		flags = {},
	}
end

return Engine
