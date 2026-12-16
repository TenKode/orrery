--!nocheck
-- The living network, simplified for the terminal: every site sends its department's traffic
-- to ORRERY-1 over the lowest-latency route; link load is the sum of what is routed over it;
-- latency is propagation plus a queue. Isolation, maintenance, cut links and the unregistered
-- node change routing the same way they do in the web build.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)

local Net = {}

local topo = Data.topo
local N = #topo.nodes
local HOP_MS = 0.35
Net.HOP_MS = HOP_MS

local MAINT_PERIOD_MS = 10 * 60000
local MAINT_OFFSET_MS = 3 * 60000
local MAINT_LENGTH_MS = 2 * 60000
local MAINT_NOTICE_MS = 60000
local PRC_RATE = 1 / 600

local DEPT_DRIVER = {
	DIRECTORATE = "dirsvc",
	SIGHT = "sightrecv",
	LEDGER = "ledgerd",
	CHORUS = "chorusd",
	FOUNDRY = "foundryd",
	AXIOM = "axiomd",
}

local RELAYS = {}
local UNKNOWN = {}
for _, n in ipairs(topo.nodes) do
	if n.kind == "relay" then
		table.insert(RELAYS, n.index)
	elseif n.kind == "unknown" then
		table.insert(UNKNOWN, n.index)
	end
end

-- One flow per originating site, towards the core.
local FLOWS = {}
Net.DEPT_NOMINAL = {}
for _, d in ipairs(Data.DEPARTMENTS) do
	Net.DEPT_NOMINAL[d] = 0
end
for _, n in ipairs(topo.nodes) do
	local rate = Data.net.originRate[n.kind] or 0
	if rate > 0 then
		local proto = n.kind == "relay" and "CTL" or "DATA"
		table.insert(FLOWS, { src = n.index, base = rate, dept = n.dept, proto = proto })
		Net.DEPT_NOMINAL[n.dept] += rate
	end
end
-- AXIOM polls every node: a small flow per site, AXIOM's own.
for _, n in ipairs(topo.nodes) do
	if n.kind ~= "core" and n.kind ~= "unknown" then
		table.insert(FLOWS, { src = n.index, base = 0.8, dept = "AXIOM", proto = "AUD" })
		Net.DEPT_NOMINAL.AXIOM += 0.8
	end
end

function Net.empty()
	local net = {
		nodeStatus = table.create(N, "up"),
		nodeLoad = table.create(N, 0),
		linkLoad = table.create(#topo.links, 0),
		linkLatency = {},
		deptMbps = {},
		totalMbps = 0,
		lostMbps = 0,
		foreignMbps = 0,
		maint = nil,
		prcCount = 0,
		captures = {},
	}
	for i, l in ipairs(topo.links) do
		net.linkLatency[i] = l.baseLatency
	end
	for _, d in ipairs(Data.DEPARTMENTS) do
		net.deptMbps[d] = 0
	end
	return net
end

-- ---------------------------------------------------------------- routing

function Net.isolatedSet(s)
	local out = {}
	for _, f in ipairs(s.flags) do
		if Util.startsWith(f, "isolated:") then
			local i = Data.nodeIndex(string.sub(f, 10))
			if i then
				out[i] = true
			end
		end
	end
	return out
end

-- Blocked nodes and links in the current state.
function Net.blockedOf(s)
	local nodes = Net.isolatedSet(s)
	if s.net.maint then
		nodes[s.net.maint.node] = true
	end
	local shown = {}
	for _, e in ipairs(s.world.active) do
		if e.kind == "unknown-node" and e.node then
			shown[e.node] = true
		end
	end
	for _, u in ipairs(UNKNOWN) do
		if not shown[u] then
			nodes[u] = true
		end
	end
	local links = {}
	for _, e in ipairs(s.world.active) do
		if e.kind == "comms" and e.links then
			for _, li in ipairs(e.links) do
				links[li] = true
			end
		end
	end
	local keyParts = {}
	for i = 1, N do
		if nodes[i] then
			table.insert(keyParts, i)
		end
	end
	table.insert(keyParts, "|")
	for li in pairs(links) do
		table.insert(keyParts, li)
	end
	return { nodes = nodes, links = links, key = table.concat(keyParts, ",") }
end

local treeCache = {}
local treeCacheSize = 0

-- Dijkstra over base latency from the core. Blocked nodes are not entered (the root always is).
function Net.treeFrom(root: number, routing)
	local cacheKey = root .. ":" .. routing.key
	local hit = treeCache[cacheKey]
	if hit then
		return hit
	end
	local cost = table.create(N, math.huge)
	local prev = table.create(N, 0)
	local via = table.create(N, 0)
	local done = {}
	cost[root] = 0
	while true do
		local best, bestCost = nil, math.huge
		for i = 1, N do
			if not done[i] and cost[i] < bestCost then
				best, bestCost = i, cost[i]
			end
		end
		if not best then
			break
		end
		done[best] = true
		for _, li in ipairs(topo.adj[best]) do
			if not routing.links[li] then
				local l = topo.links[li]
				local other = l.a == best and l.b or l.a
				if not routing.nodes[other] and not done[other] then
					local c = bestCost + l.baseLatency + HOP_MS
					if c < cost[other] then
						cost[other] = c
						prev[other] = best
						via[other] = li
					end
				end
			end
		end
	end
	local tree = { cost = cost, prev = prev, via = via, root = root }
	if treeCacheSize > 64 then
		table.clear(treeCache)
		treeCacheSize = 0
	end
	treeCache[cacheKey] = tree
	treeCacheSize += 1
	return tree
end

-- Node indices from the root to `to`; empty when unreachable.
function Net.pathTo(tree, to: number)
	if tree.cost[to] == math.huge then
		return {}
	end
	local rev = { to }
	local v = to
	while tree.prev[v] ~= 0 do
		v = tree.prev[v]
		table.insert(rev, v)
	end
	local out = {}
	for i = #rev, 1, -1 do
		table.insert(out, rev[i])
	end
	return out
end

function Net.linksOf(path)
	local out = {}
	for i = 2, #path do
		local a, b = path[i - 1], path[i]
		for _, li in ipairs(topo.adj[a]) do
			local l = topo.links[li]
			if (l.a == a and l.b == b) or (l.a == b and l.b == a) then
				table.insert(out, li)
				break
			end
		end
	end
	return out
end

-- Paths and links from every reachable node to the core, cached per routing state.
local planCache = {}
local planCacheSize = 0
function Net.planFor(routing, tree)
	local hit = planCache[routing.key]
	if hit then
		return hit
	end
	local plan = {}
	for i = 1, N do
		if not routing.nodes[i] then
			local path = Net.pathTo(tree, i)
			if #path > 0 then
				plan[i] = { path = path, links = Net.linksOf(path) }
			end
		end
	end
	if planCacheSize > 64 then
		table.clear(planCache)
		planCacheSize = 0
	end
	planCache[routing.key] = plan
	planCacheSize += 1
	return plan
end

-- ---------------------------------------------------------------- maintenance

function Net.maintenanceAt(time: number)
	local slot = math.floor((time - MAINT_OFFSET_MS) / MAINT_PERIOD_MS)
	local from = slot * MAINT_PERIOD_MS + MAINT_OFFSET_MS
	local function pick(sl)
		return RELAYS[math.floor(Util.noise1(0x5eed, 77, sl) * #RELAYS) % #RELAYS + 1]
	end
	if time < from + MAINT_LENGTH_MS then
		return { node = pick(slot), from = from, ["until"] = from + MAINT_LENGTH_MS }
	end
	local nxt = from + MAINT_PERIOD_MS
	return { node = pick(slot + 1), from = nxt, ["until"] = nxt + MAINT_LENGTH_MS }
end

local function tickMaintenance(s, E, isolated)
	local n = s.net
	local w = Net.maintenanceAt(s.time)
	local prev = s.time - Data.TICK_MS
	local id = topo.nodes[w.node].id
	local skip = isolated[w.node]
	if prev < w.from - MAINT_NOTICE_MS and s.time >= w.from - MAINT_NOTICE_MS and not skip then
		E.log(s, "cron", "relay maintenance in 60 s: " .. id .. ", 2 min, traffic will reroute")
	end
	if s.time >= w.from and s.time < w["until"] and not skip then
		if not n.maint or n.maint.node ~= w.node then
			n.maint = w
			E.log(s, "cron", id .. " entering scheduled maintenance")
		end
	elseif n.maint then
		E.log(s, "cron", topo.nodes[n.maint.node].id .. " maintenance complete, back in service")
		n.maint = nil
	end
end

-- ---------------------------------------------------------------- traffic

local function extraFlows(s)
	local out = {}
	for _, e in ipairs(s.world.active) do
		if e.kind == "breach" and e.node then
			table.insert(out, { src = e.node, rate = 48, dept = nil })
		elseif e.kind == "transmission" and e.node then
			table.insert(out, { src = e.node, rate = 26, dept = "SIGHT" })
		elseif e.kind == "unknown-node" and e.node then
			table.insert(out, { src = e.node, rate = 11, dept = nil })
		end
	end
	return out
end

function Net.tick(s, E, alive)
	local n = s.net
	local isolated = Net.isolatedSet(s)
	tickMaintenance(s, E, isolated)
	local routing = Net.blockedOf(s)
	local tree = Net.treeFrom(topo.core, routing)
	local nodeMbps = table.create(N, 0)
	local linkMbps = table.create(#topo.links, 0)
	local dept = {}
	for _, d in ipairs(Data.DEPARTMENTS) do
		dept[d] = 0
	end
	local total, lost, foreign = 0, 0, 0
	local t = s.tick / 120
	local ctlOn = alive.netd == true

	local plan = Net.planFor(routing, tree)
	local function route(src, rate)
		local entry = plan[src]
		if not entry then
			return false
		end
		for _, v in ipairs(entry.path) do
			nodeMbps[v] += rate
		end
		for _, li in ipairs(entry.links) do
			linkMbps[li] += rate
		end
		return true
	end

	for i, f in ipairs(FLOWS) do
		local gate
		if f.proto == "CTL" then
			gate = ctlOn and 1 or 0
		else
			gate = alive[DEPT_DRIVER[f.dept]] and 1 or 0.04
		end
		local offered = f.base * (0.55 + 0.9 * (Util.noise1(s.seed, 3000 + i, t) * 0.75 + Util.noise1(s.seed, 3500 + i, t * 3.1) * 0.25)) * gate
		if offered > 0 then
			if route(f.src, offered) then
				total += offered
				dept[f.dept] += offered
			else
				lost += offered
			end
		end
	end
	for _, x in ipairs(extraFlows(s)) do
		if route(x.src, x.rate) then
			total += x.rate
			if x.dept then
				dept[x.dept] += x.rate
			else
				foreign += x.rate
			end
		else
			lost += x.rate
		end
	end

	for _, node in ipairs(topo.nodes) do
		local i = node.index
		local load = nodeMbps[i] / node.capacity
		n.nodeLoad[i] = load
		if isolated[i] then
			n.nodeStatus[i] = "down"
		elseif node.kind == "unknown" and routing.nodes[i] then
			n.nodeStatus[i] = "hidden"
		elseif n.maint and n.maint.node == i then
			n.nodeStatus[i] = "maint"
		elseif tree.cost[i] == math.huge then
			n.nodeStatus[i] = "unreachable"
		elseif load > 0.92 then
			n.nodeStatus[i] = "degraded"
		else
			n.nodeStatus[i] = "up"
		end
	end
	for _, l in ipairs(topo.links) do
		local u = math.min(1, linkMbps[l.index] / l.capacity)
		n.linkLoad[l.index] = u
		local q = math.min(u, 0.97)
		n.linkLatency[l.index] = l.baseLatency + (l.medium == "sat" and 9 or 0.8) * (q / (1 - q))
	end
	n.deptMbps = dept
	n.totalMbps = total
	n.lostMbps = lost
	n.foreignMbps = foreign

	-- Precursor captures: rare, from a reachable station, always 11.040 s ahead.
	if alive.sightrecv and s.rng:chance(PRC_RATE) then
		local stations = {}
		for _, node in ipairs(topo.nodes) do
			if node.kind == "station" and not routing.nodes[node.index] and tree.cost[node.index] ~= math.huge then
				table.insert(stations, node)
			end
		end
		if #stations > 0 then
			local st = s.rng:pick(stations)
			n.prcCount += 1
			local register = string.format("PRC-%d-%04d", Util.year(s.time), 1100 + (bit32.rshift(s.seed, 8) % 300) + n.prcCount)
			table.insert(n.captures, { register = register, station = st.index, time = s.time })
			if #n.captures > 24 then
				table.remove(n.captures, 1)
			end
			E.log(s, "sightrecv", "precursor capture at " .. st.id .. ", register " .. register .. ", lead +11.040 s", "warn")
		end
	end
end

-- Round-trip-able one-way latency along a path.
function Net.pathLatency(s, path)
	local ms = HOP_MS * math.max(0, #path - 1)
	for _, li in ipairs(Net.linksOf(path)) do
		ms += s.net.linkLatency[li] or 0
	end
	return ms
end

function Net.findNode(arg: string?)
	if not arg or arg == "" then
		return nil
	end
	local key = string.upper(arg)
	local i = topo.byId[key]
	if i then
		return topo.nodes[i]
	end
	for _, n in ipairs(topo.nodes) do
		if Util.endsWith(n.id, "-" .. key) then
			return n
		end
	end
	return nil
end

return Net
