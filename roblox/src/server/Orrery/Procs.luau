--!nocheck
-- Resident processes and the host load they add up to. Host CPU is the sum of process demand,
-- so ps, status and sysinfo always agree. wardend has no owner and wakes every 11.04 s.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)

local Procs = {}

Procs.WARDEN_PID = 1104
local RESPAWN = { axiomd = 120, sightrecv = 160, netd = 80, ledgerd = 60, klogd = 20, cron = 40 }
local DEFAULT_RESPAWN = 100
local KERNEL_MIB = 2600
local LEAD_MS = 11040

function Procs.initial(seed: number, flagSet)
	local list = {}
	local pid = 0
	for i, def in ipairs(Data.procDefs) do
		if def.transient then
			continue
		end
		if def.name == "wardend" then
			table.insert(list, { pid = Procs.WARDEN_PID, def = i, name = def.name, owner = def.owner, since = -1 })
			continue
		end
		pid = i <= 2 and i or pid + 1 + math.floor(Util.noise1(seed, 4000, i - 1) * 23)
		-- Processes stopped for good in an earlier session stay stopped.
		if def.kill == "yes" and flagSet["killed:" .. def.name] then
			continue
		end
		table.insert(list, { pid = pid, def = i, name = def.name, owner = def.owner, since = -1, cpu = 0, mem = 0 })
	end
	return { list = list, respawn = {}, nextPid = 1200 + math.floor(Util.noise1(seed, 4001, 0) * 300) }
end

function Procs.aliveNames(s)
	local out = {}
	for _, p in ipairs(s.procs.list) do
		out[p.name] = true
	end
	return out
end

function Procs.spawn(s, name: string): number
	local i = Data.procDefIndex[name]
	local def = Data.procDefs[i]
	local pid = s.procs.nextPid
	s.procs.nextPid += 1
	table.insert(s.procs.list, { pid = pid, def = i, name = name, owner = def.owner, since = s.tick, cpu = 0, mem = 0 })
	return pid
end

function Procs.reap(s, pid: number?)
	if not pid then
		return
	end
	for i, p in ipairs(s.procs.list) do
		if p.pid == pid then
			table.remove(s.procs.list, i)
			return
		end
	end
end

function Procs.alive(s, pid: number?): boolean
	if not pid then
		return false
	end
	for _, p in ipairs(s.procs.list) do
		if p.pid == pid then
			return true
		end
	end
	return false
end

function Procs.tick(s, E)
	local p = s.procs
	for i = #p.respawn, 1, -1 do
		local r = p.respawn[i]
		if s.tick >= r.at then
			table.remove(p.respawn, i)
			local def = Data.procDefs[r.def]
			local pid = p.nextPid
			p.nextPid += 1
			table.insert(p.list, { pid = pid, def = r.def, name = def.name, owner = def.owner, since = s.tick, cpu = 0, mem = 0 })
			E.log(s, "watchdog", "restarted " .. def.name .. " as pid " .. pid)
		end
	end

	local t = s.tick / 160
	local workload = Util.fractal(s.seed, 900, t * 0.35)
	local total = 0
	local demand = {}
	for i, proc in ipairs(p.list) do
		local def = Data.procDefs[proc.def]
		local cores
		if def.name == "wardend" then
			local phase = s.time % LEAD_MS
			cores = phase < 250 and 0.45 or phase < 750 and 0.9 or phase < 1000 and 0.45 or 0.03
		else
			local act = Util.clamp(0.1 + workload * 0.55 + Util.fractal(s.seed, 200 + proc.def, t * 1.3) * 0.55 - 0.15, 0, 1)
			if def.drives then
				local nominal = E.Net.DEPT_NOMINAL[def.drives]
				act *= 0.3 + 0.7 * math.min(1.4, (s.net.deptMbps[def.drives] or 0) / ((nominal and nominal > 0) and nominal or 1))
			end
			cores = def.weight * act
		end
		demand[i] = cores
		total += cores
	end
	local scale = total > Data.CORE_COUNT * 0.97 and (Data.CORE_COUNT * 0.97) / total or 1
	local memSum = 0
	for i, proc in ipairs(p.list) do
		local def = Data.procDefs[proc.def]
		local c = demand[i] * scale
		proc.cpu = c * 100
		proc.mem = math.floor(def.mem * (0.85 + 0.3 * Util.clamp(c / (def.weight > 0 and def.weight or 1), 0, 1)) + 0.5)
		memSum += proc.mem
	end
	s.cpuLoad = (total * scale) / Data.CORE_COUNT
	local cache = math.min(0.18 * Data.MEM_TOTAL_MIB, math.max(0, s.tick) * 0.03) + Util.fractal(s.seed, 950, t * 0.2) * 900
	s.memUsedMiB = math.min(Data.MEM_TOTAL_MIB, math.floor(KERNEL_MIB + memSum + cache + 0.5))
end

-- Applies a kill. Returns "ok" | "no-such" | "protected" | "denied" | "unowned".
function Procs.kill(s, E, pid: number): string
	local p = s.procs
	local idx, proc = nil, nil
	for i, x in ipairs(p.list) do
		if x.pid == pid then
			idx, proc = i, x
			break
		end
	end
	if not proc then
		E.log(s, "kernel", "kill: pid " .. pid .. ": no such process")
		return "no-such"
	end
	local def = Data.procDefs[proc.def]
	if def.owner == "none" then
		E.log(s, "kernel", "kill: pid " .. pid .. " (" .. def.name .. "): process has no owner; signal not delivered", "warn")
		E.addFlag(s, "tried:wardend")
		return "unowned"
	end
	if def.kill == "no" then
		E.log(s, "kernel", "kill: pid " .. pid .. " (" .. def.name .. "): operation not permitted")
		return "protected"
	end
	if s.clearance < 2 then
		E.log(s, "axiomd", "kill refused: " .. s.operator .. " -> " .. def.name .. ", requires C2 ASH", "warn")
		E.addFlag(s, "denied:kill:" .. def.name)
		return "denied"
	end
	table.remove(p.list, idx)
	E.addFlag(s, "killed:" .. def.name)
	local restart = def.kill == "watchdog"
	if restart then
		table.insert(p.respawn, { def = proc.def, at = s.tick + (RESPAWN[def.name] or DEFAULT_RESPAWN) })
	end
	if def.name == "axiomd" then
		E.log(s, "kernel", "axiomd (pid " .. pid .. ") terminated by " .. s.operator .. "; internal audit offline", "crit")
		E.log(s, "watchdog", "axiomd will be restarted in 30 s; incident filed", "crit")
		s.integrity = math.max(0, s.integrity - 6)
	else
		E.log(s, "kernel", def.name .. " (pid " .. pid .. ") terminated by " .. s.operator .. (restart and "; watchdog will restart it" or ""), "warn")
	end
	return "ok"
end

return Procs
