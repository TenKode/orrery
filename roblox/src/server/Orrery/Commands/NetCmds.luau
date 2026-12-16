--!nocheck
-- Commands over the network and process table: ps, kill, netstat, connect, trace, isolate.

local H = require(script.Parent.Common)
local Util = H.Util
local Data = H.Data
local Net = H.Net

local topo = Data.topo
local pad, padS = Util.padEnd, Util.padStart

local function ms(v: number): string
	return v >= 100 and tostring(math.floor(v + 0.5)) or Util.fixed(v, 2)
end

local function latlon(n): string
	return string.format("%.2f%s %.2f%s", math.abs(n.lat), n.lat >= 0 and "N" or "S", math.abs(n.lon), n.lon >= 0 and "E" or "W")
end

local function status(s, i)
	return s.net.nodeStatus[i] or "up"
end

local function netdUp(s): boolean
	return H.Procs.aliveNames(s).netd == true
end

local function target(cmd, arg, env, io)
	local s = env.s
	if not arg then
		io.err("usage: " .. cmd .. " <node>")
		return nil
	end
	if not netdUp(s) then
		io.err(cmd .. ": netd not running; node table unavailable until the watchdog restarts it")
		return nil
	end
	local node = Net.findNode(arg)
	if not node or status(s, node.index) == "hidden" then
		io.err(cmd .. ": " .. arg .. ": unknown host")
		return nil
	end
	if node.clearance > s.clearance then
		io.err(cmd .. ": " .. node.id .. ": permission denied (requires " .. H.lvl(node.clearance) .. ")")
		io.out("attempt recorded by axiomd", "dim")
		io.intent({ type = "access/denied", target = "node:" .. node.id })
		return nil
	end
	return node
end

return {
	{
		name = "ps",
		usage = "ps [-s cpu|mem]",
		summary = "list mainframe processes",
		detail = "Names longer than 15 characters are truncated by the kernel.\n-s cpu   sort by processor use\n-s mem   sort by resident memory",
		run = function(args, env, io)
			local s = env.s
			local _, rest = H.Shell.splitFlags(args)
			local sort = table.find(args, "-s") and rest[1] or nil
			local rows = table.clone(s.procs.list)
			table.sort(rows, function(a, b)
				if sort == "cpu" then
					return (a.cpu or 0) > (b.cpu or 0)
				elseif sort == "mem" then
					return (a.mem or 0) > (b.mem or 0)
				end
				return a.pid < b.pid
			end)
			local narrow = env.cols < 60
			io.out(narrow and "  PID OWNER     %CPU    RSS COMMAND" or "  PID OWNER        %CPU    RSS MiB  START     COMMAND", "dim")
			for _, p in ipairs(rows) do
				local owner = p.owner == "none" and "?" or string.lower(p.owner)
				local start = p.since < 0 and "boot    " or Util.hms(s.time - (s.tick - p.since) * Data.TICK_MS)
				local name = string.sub(p.name, 1, 15)
				local cpu = Util.fixed(p.cpu or 0, 1)
				if narrow then
					io.out(padS(tostring(p.pid), 5) .. " " .. pad(string.sub(owner, 1, 8), 8) .. " " .. padS(cpu, 6) .. " " .. padS(tostring(p.mem or 0), 6) .. " " .. name, p.owner == "none" and "hi" or "normal")
				else
					io.out(padS(tostring(p.pid), 5) .. " " .. pad(owner, 11) .. " " .. padS(cpu, 6) .. " " .. padS(tostring(p.mem or 0), 10) .. "  " .. start .. "  " .. name, p.owner == "none" and "hi" or "normal")
				end
			end
			if #s.procs.respawn > 0 then
				local names = Util.map(s.procs.respawn, function(r)
					return Data.procDefs[r.def].name
				end)
				io.out("watchdog: restart pending for " .. table.concat(names, ", "), "warn")
			end
		end,
	},
	{
		name = "kill",
		usage = "kill <pid|name>",
		summary = "stop a process",
		detail = "Processes under the watchdog are restarted after a delay. Others stay down,\nand some decisions are remembered by AXIOM. Requires C2 for mainframe services.",
		completes = "proc",
		run = function(args, env, io)
			local s = env.s
			local arg = args[1]
			if not arg then
				return io.err("usage: kill <pid|name>")
			end
			local proc
			if string.match(arg, "^%d+$") then
				proc = Util.find(s.procs.list, function(p)
					return p.pid == tonumber(arg)
				end)
			else
				proc = Util.find(s.procs.list, function(p)
					return p.name == arg
				end)
			end
			if not proc then
				return io.err("kill: " .. arg .. ": no such process")
			end
			local def = Data.procDefs[proc.def]
			io.intent({ type = "proc/kill", pid = proc.pid })
			if def.owner == "none" then
				return io.err("kill: (" .. proc.pid .. ") " .. proc.name .. ": process has no owner; signal not delivered")
			end
			if def.kill == "no" then
				return io.err("kill: (" .. proc.pid .. ") " .. proc.name .. ": operation not permitted")
			end
			if s.clearance < 2 then
				io.err("kill: (" .. proc.pid .. ") " .. proc.name .. ": permission denied (requires C2 ASH)")
				io.out("attempt recorded by axiomd", "dim")
				return
			end
			io.out("sent SIGTERM to " .. proc.pid .. " (" .. proc.name .. ")", proc.name == "axiomd" and "crit" or "normal")
			if def.kill == "watchdog" then
				io.out("watchdog: restart scheduled", "dim")
			end
			if proc.name == "axiomd" then
				io.out("internal audit is offline. this has been noticed.", "crit")
			end
		end,
	},
	{
		name = "netstat",
		usage = "netstat [-n | -l]",
		summary = "network traffic summary",
		detail = "-n   node table\n-l   every link, busiest first",
		run = function(args, env, io)
			local s = env.s
			local n = s.net
			local flags = H.Shell.splitFlags(args)
			if flags.n then
				io.out("NODE          KIND      DEPT          STATUS        LOAD", "dim")
				for _, node in ipairs(topo.nodes) do
					local st = status(s, node.index)
					if st ~= "hidden" then
						local hidden = node.clearance > s.clearance
						io.out(
							pad(node.id, 13) .. " " .. pad(node.kind, 9) .. " " .. pad(hidden and "--" or node.dept, 13) .. " " .. pad(st, 12) .. " " .. H.bar(n.nodeLoad[node.index] or 0, 10),
							(st == "down" or st == "unreachable") and "warn" or st == "maint" and "dim" or "normal"
						)
					end
				end
				return
			end
			local counts, order = {}, {}
			for _, st in ipairs(n.nodeStatus) do
				if st ~= "hidden" then
					if not counts[st] then
						counts[st] = 0
						table.insert(order, st)
					end
					counts[st] += 1
				end
			end
			local known = 0
			local parts = {}
			for _, st in ipairs(order) do
				known += counts[st]
				table.insert(parts, counts[st] .. " " .. st)
			end
			io.out("ORRERY network at " .. Util.hms(s.time) .. " Z", "hi")
			io.out("  nodes      " .. known .. ": " .. table.concat(parts, ", "))
			io.out("  links      " .. #topo.links)
			io.out("  delivered  " .. Util.fixed(n.totalMbps, 1) .. " Mbit/s" .. (n.lostMbps > 0.05 and (", lost " .. Util.fixed(n.lostMbps, 1) .. " Mbit/s") or ""), n.lostMbps > 5 and "warn" or "normal")
			if n.maint then
				io.out("  maint      " .. topo.nodes[n.maint.node].id .. " until " .. Util.hms(n.maint["until"]) .. " Z", "dim")
			end
			io.out("")
			io.out("  DEPT          Mbit/s", "dim")
			local barW = env.cols < 60 and 14 or 24
			for _, d in ipairs(Data.DEPARTMENTS) do
				local v = n.deptMbps[d] or 0
				io.out("  " .. pad(d, 12) .. " " .. padS(Util.fixed(v, 1), 7) .. "  " .. H.bar(n.totalMbps > 0 and v / n.totalMbps or 0, barW))
			end
			if n.foreignMbps > 0 then
				io.out("  " .. pad("(no owner)", 12) .. " " .. padS(Util.fixed(n.foreignMbps, 1), 7) .. "  " .. H.bar(n.foreignMbps / math.max(1e-9, n.totalMbps), barW), "crit")
			end
			io.out("")
			local idx = {}
			for i = 1, #topo.links do
				idx[i] = i
			end
			table.sort(idx, function(a, b)
				return (n.linkLoad[a] or 0) > (n.linkLoad[b] or 0)
			end)
			local show = flags.l and #idx or math.min(8, #idx)
			local narrow = env.cols < 72
			io.out(narrow and "  LINK                       LOAD    LAT ms" or "  LINK                         MEDIUM     LOAD          LATENCY", "dim")
			for k = 1, show do
				local l = topo.links[idx[k]]
				local name = topo.nodes[l.a].id .. " - " .. topo.nodes[l.b].id
				local load = n.linkLoad[l.index] or 0
				local lat = ms(n.linkLatency[l.index] or 0)
				if narrow then
					io.out("  " .. pad(string.sub(name, 1, 25), 25) .. " " .. padS(math.floor(load * 100 + 0.5) .. "%", 5) .. " " .. padS(lat, 8))
				else
					io.out("  " .. pad(name, 28) .. " " .. pad(l.medium, 10) .. " " .. H.bar(load, 10) .. " " .. padS(lat, 7) .. " ms")
				end
			end
			if not flags.l then
				io.out("  (" .. (#topo.links - show) .. " more; netstat -l)", "dim")
			end
		end,
	},
	{
		name = "connect",
		usage = "connect <node>",
		summary = "open a session on a network node",
		detail = "Node names can be shortened to their last part: connect KV.",
		minClearance = 2,
		completes = "node",
		run = function(args, env, io)
			local s = env.s
			local node = target("connect", args[1], env, io)
			if not node then
				return
			end
			local st = status(s, node.index)
			if node.index == topo.core then
				return io.out("connect: already connected to ORRERY-1 (T-11, rack 11)", "dim")
			end
			if st == "down" then
				return io.err("connect: " .. node.id .. ": no route to host (isolated)")
			end
			if st == "maint" and s.net.maint then
				return io.err("connect: " .. node.id .. ": connection refused (scheduled maintenance until " .. Util.hms(s.net.maint["until"]) .. " Z)")
			end
			local tree = Net.treeFrom(topo.core, Net.blockedOf(s))
			local path = Net.pathTo(tree, node.index)
			if #path == 0 then
				return io.err("connect: " .. node.id .. ": no route to host")
			end
			local rtt = 2 * Net.pathLatency(s, path)
			local names = Util.map(path, function(i)
				return topo.nodes[i].id
			end)
			io.out("Trying " .. node.id .. " via " .. table.concat(names, " > ") .. " ...", "dim")
			io.out("Connected (round trip " .. ms(rtt) .. " ms).", "dim")
			io.out("")
			if node.kind == "unknown" then
				io.out("T-11 RECV  // channel key accepted", "hi")
				io.out("  there is no commissioning record for this host.")
				io.out("  it already had a session open for T-11. it was waiting.")
				io.out("  mirrored 3 files to ~/recv", "warn")
				io.out("")
				io.out("Connection closed by foreign host.", "dim")
				io.intent({ type = "net/connect", node = node.id })
				return
			end
			io.out(node.id .. "   " .. node.name, "hi")
			io.out("  department   " .. pad(node.dept, 14) .. " commissioned " .. node.since)
			io.out("  status       " .. pad(st, 14) .. " load " .. math.floor((s.net.nodeLoad[node.index] or 0) * 100 + 0.5) .. "% of " .. node.capacity .. " Mbit/s")
			io.out("  position     " .. latlon(node))
			local links = Util.map(topo.adj[node.index], function(li)
				local l = topo.links[li]
				return topo.nodes[l.a == node.index and l.b or l.a].id .. " (" .. l.medium .. ")"
			end)
			io.out("  links        " .. table.concat(links, ", "))
			if node.note and node.note ~= "" then
				io.out("  note         " .. node.note)
			end
			if node.docs and #node.docs > 0 then
				io.out("  cases        " .. table.concat(node.docs, ", "))
			end
			io.out("")
			io.out("Connection closed by foreign host.", "dim")
			io.intent({ type = "net/connect", node = node.id })
		end,
	},
	{
		name = "trace",
		usage = "trace <node>",
		summary = "trace the route to a node",
		minClearance = 2,
		completes = "node",
		run = function(args, env, io)
			local s = env.s
			local node = target("trace", args[1], env, io)
			if not node then
				return
			end
			io.intent({ type = "flag", flag = "cmd:trace" })
			local st = status(s, node.index)
			io.out("trace to " .. node.id .. " (" .. node.name .. "), 30 hops max", "dim")
			if st == "down" or st == "maint" then
				io.out("  1  ORRERY-1          " .. padS(ms(Net.HOP_MS), 8) .. " ms")
				io.out("  2  * * *")
				io.err("trace: " .. node.id .. ": " .. (st == "down" and "host isolated" or "host in scheduled maintenance"))
				return
			end
			local path = Net.pathTo(Net.treeFrom(topo.core, Net.blockedOf(s)), node.index)
			if #path == 0 then
				io.out("  1  * * *")
				return io.err("trace: " .. node.id .. ": no route to host")
			end
			local links = Net.linksOf(path)
			local acc = 0
			for i, v in ipairs(path) do
				local l = i > 1 and topo.links[links[i - 1]] or nil
				if l then
					acc += (s.net.linkLatency[l.index] or 0) + Net.HOP_MS
				end
				io.out(padS(tostring(i), 3) .. "  " .. pad(topo.nodes[v].id, 14) .. " " .. padS(ms(acc + Net.HOP_MS), 8) .. " ms   " .. (l and (l.medium .. ", " .. math.floor(l.km + 0.5) .. " km") or "local"))
			end
			io.out(#path .. " hops, " .. ms(acc) .. " ms one way", "dim")
		end,
	},
	{
		name = "isolate",
		usage = "isolate <node> --confirm",
		summary = "cut a node off the network permanently",
		detail = "Isolation is recorded against your operator number and cannot be reversed from T-11.",
		minClearance = 2,
		completes = "node",
		run = function(args, env, io)
			local flags, rest = H.Shell.splitFlags(args)
			local node = target("isolate", rest[1], env, io)
			if not node then
				return
			end
			if node.index == topo.core then
				return io.err("isolate: refusing to isolate ORRERY-1 from itself")
			end
			if status(env.s, node.index) == "down" then
				return io.err("isolate: " .. node.id .. ": already isolated")
			end
			if not flags.confirm then
				io.out("isolate: " .. node.id .. " (" .. node.name .. ") will be cut off from every link.", "warn")
				io.out("Traffic it originates will be lost; traffic through it will reroute.", "warn")
				io.out("This cannot be undone from T-11. Repeat with --confirm to proceed.", "warn")
				return
			end
			io.intent({ type = "net/isolate", node = node.id })
			io.out("netd: " .. node.id .. " isolated. Routes recomputed.", "crit")
		end,
	},
}
