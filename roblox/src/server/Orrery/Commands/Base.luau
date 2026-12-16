--!nocheck
-- The documented basics: help, the filesystem, the archive, clearance, and a few curiosities.

local H = require(script.Parent.Common)
local Util = H.Util
local Data = H.Data
local Vfs = H.Vfs
local Archive = H.Archive

local pad, padS = Util.padEnd, Util.padStart
local lvl = H.lvl

local function listing(env, io, args, cmd)
	local s = env.s
	local flags, rest = H.Shell.splitFlags(args)
	local target = rest[1] or "."
	local abs = Vfs.normalize(target, env.cwd, env.vfs.home)
	local look = env.vfs:lookup(abs, s.clearance, s.flagSet)
	if look.ok and look.node.kind == "file" then
		io.out(look.node.name)
		return
	end
	local r = H.resolveDir(env, target)
	if not r.ok then
		if r.need then
			H.denied(io, cmd, Vfs.tilde(r.path, env.vfs.home), r.need, "fs:" .. r.path)
		else
			io.err(cmd .. ": " .. target .. ": " .. r.msg)
		end
		return
	end
	local all = flags.a == true
	local entries = env.vfs:list(r.dir, all, s.flagSet)
	if all then
		io.intent({ type = "flag", flag = "ls-a:" .. Vfs.tilde(r.path, env.vfs.home) })
	end
	if #entries == 0 then
		io.out(all and "(empty)" or "(empty; hidden entries are not shown)", "dim")
		return
	end
	local function locked(n)
		return (n.clearance or 1) > s.clearance
	end
	if flags.l then
		io.out("total " .. #entries, "dim")
		for _, e in ipairs(entries) do
			local kind = e.kind == "dir" and "d" or (e.corrupted and "!" or "-")
			local mtime = e.mtime == "now" and Util.isoDate(s.time) or (e.mtime or "1983-11-07")
			local name = e.kind == "dir" and e.name .. "/" or e.name
			io.out(kind .. (locked(e) and "---" or "r-x") .. "  C" .. (e.clearance or 1) .. "  " .. pad(mtime, 10) .. "  " .. name, locked(e) and "dim" or "normal")
		end
		return
	end
	local names = Util.map(entries, function(e)
		return e.kind == "dir" and e.name .. "/" or e.name
	end)
	local width = 0
	for _, n in ipairs(names) do
		width = math.max(width, Util.len(n))
	end
	width += 2
	local perRow = math.max(1, math.floor(math.min(72, env.cols - 2) / width))
	for i = 1, #names, perRow do
		local row = {}
		for j = i, math.min(#names, i + perRow - 1) do
			table.insert(row, pad(names[j], width))
		end
		io.out((string.gsub(table.concat(row), "%s+$", "")))
	end
	local sealed = #Util.filter(entries, locked)
	if sealed > 0 then
		io.out(sealed .. " sealed above your clearance", "dim")
	end
end

local COMMANDS
COMMANDS = {
	{
		name = "help",
		usage = "help [command]",
		summary = "list commands, or describe one",
		completes = "command",
		run = function(args, env, io)
			local s = env.s
			local all = H.Shell.COMMANDS
			local name = args[1]
			if name then
				local c = Util.find(all, function(x)
					return x.name == string.lower(name) and (not x.secret or s.flagSet["cmd:" .. x.name])
				end)
				if not c then
					return io.err("help: no entry for " .. name)
				end
				io.out("usage: " .. c.usage, "hi")
				io.out(c.summary)
				if c.detail then
					for _, l in ipairs(Util.split(c.detail, "\n")) do
						io.out(l, "dim")
					end
				end
				if (c.minClearance or 1) > s.clearance then
					io.out("restricted: requires " .. lvl(c.minClearance or 1), "warn")
				end
				return
			end
			local visible = Util.filter(all, function(c)
				return not c.secret
			end)
			local allowed = Util.filter(visible, function(c)
				return (c.minClearance or 1) <= s.clearance
			end)
			io.out("commands available at " .. lvl(s.clearance) .. ":", "hi")
			for _, c in ipairs(allowed) do
				if env.cols < 64 then
					io.out("  " .. c.usage)
					io.out("      " .. c.summary, "dim")
				else
					io.out("  " .. pad(c.usage, 34) .. " " .. c.summary)
				end
			end
			local restricted = #visible - #allowed
			if restricted > 0 then
				io.out(restricted .. " further commands are restricted above your clearance.", "dim")
			end
		end,
	},
	{
		name = "man",
		usage = "man <command>",
		summary = "manual pages (withdrawn)",
		completes = "command",
		run = function(args, env, io)
			io.out("man: manual pages withdrawn 1994-07-01 (memo 94-07). showing help.", "dim")
			COMMANDS[1].run(args, env, io)
		end,
	},
	{
		name = "status",
		usage = "status",
		summary = "mainframe status summary",
		run = function(_args, env, io)
			local s = env.s
			io.out("ORRERY-1 status at " .. H.utc(s.time) .. " Z", "hi")
			local integ = s.integrity >= 90 and "nominal" or s.integrity >= 60 and "degraded" or "CRITICAL"
			io.out("  integrity   " .. padS(Util.fixed(s.integrity, 2), 6) .. "%   " .. integ, s.integrity < 60 and "crit" or "normal")
			io.out("  load        " .. padS(Util.fixed(s.cpuLoad * 100, 1), 6) .. "%   " .. Data.CORE_COUNT .. " cores")
			io.out("  memory      " .. padS(Util.fixed(s.memUsedMiB / 1024, 1), 6) .. " / " .. (Data.MEM_TOTAL_MIB // 1024) .. " GiB")
			io.out("  link        T-11 <-> ORRERY-1, encrypted, up " .. Util.elapsed(math.max(0, s.tick) * Data.TICK_MS))
			if s.review then
				local left = math.max(0, math.ceil((s.review.due - s.tick) * Data.TICK_MS / 1000))
				io.out("  review      " .. lvl(s.review.level) .. " in progress, " .. left .. " s")
			else
				io.out("  review      none pending")
			end
			local dark, maint = 0, s.net.maint ~= nil
			for _, st in ipairs(s.net.nodeStatus) do
				if st == "down" or st == "unreachable" then
					dark += 1
				end
			end
			io.out("  network     " .. padS(Util.fixed(s.net.totalMbps, 1), 6) .. "    Mbit/s, " .. #Data.topo.nodes .. " nodes, " .. dark .. " dark" .. (maint and ", 1 in maintenance" or ""), dark > 0 and "warn" or "normal")
			local pending = #s.procs.respawn
			io.out("  processes   " .. padS(tostring(#s.procs.list), 6) .. "    " .. (pending > 0 and pending .. " awaiting watchdog restart" or "all services running"), pending > 0 and "warn" or "normal")
			local open = #Util.filter(s.world.active, function(e)
				return e.major
			end)
			io.out("  incidents   " .. padS(tostring(open), 6) .. "    open, " .. #s.world.incidents .. " on file", open > 0 and "crit" or "normal")
			local unread = H.unreadCount(s)
			if unread > 0 then
				io.out("  mail        " .. padS(tostring(unread), 6) .. "    unread; run 'mail'", "hi")
			end
		end,
	},
	{
		name = "whoami",
		usage = "whoami",
		summary = "your operator identity",
		run = function(_args, env, io)
			local s = env.s
			io.out(s.operator, "hi")
			io.out("  clearance   " .. lvl(s.clearance))
			io.out("  terminal    T-11, sublevel B4, rack 11")
			io.out("  session     " .. string.format("%03d", s.session))
			io.out("  enrolled    " .. H.utc(s.firstContact) .. " Z")
			io.out("  previous    REYES, M. (LEDGER), released 2026-11-02", "dim")
		end,
	},
	{
		name = "ls",
		usage = "ls [-a] [-l] [path]",
		summary = "list a directory",
		detail = "-a  include hidden entries\n-l  long form: type, access, clearance, date",
		completes = "path",
		run = function(args, env, io)
			listing(env, io, args, "ls")
		end,
	},
	{
		name = "dir",
		usage = "dir [path]",
		summary = "list a directory (deprecated)",
		completes = "path",
		run = function(args, env, io)
			io.out("dir: deprecated 1994-02-11, use ls", "dim")
			listing(env, io, args, "dir")
		end,
	},
	{
		name = "cd",
		usage = "cd [path]",
		summary = "change directory",
		completes = "dir",
		run = function(args, env, io)
			local target = args[1] or "~"
			local r = H.resolveDir(env, target)
			if not r.ok then
				if r.need then
					H.denied(io, "cd", Vfs.tilde(r.path, env.vfs.home), r.need, "fs:" .. r.path)
				else
					io.err("cd: " .. target .. ": " .. r.msg)
				end
				return
			end
			io.cd(r.path)
		end,
	},
	{
		name = "pwd",
		usage = "pwd",
		summary = "print working directory",
		run = function(_args, env, io)
			io.out(env.cwd)
		end,
	},
	{
		name = "cat",
		usage = "cat <file>",
		summary = "print a file",
		completes = "path",
		run = function(args, env, io)
			local s = env.s
			if #args == 0 then
				return io.err("cat: missing file operand")
			end
			for _, target in ipairs(args) do
				local abs = Vfs.normalize(target, env.cwd, env.vfs.home)
				local r = env.vfs:lookup(abs, s.clearance, s.flagSet)
				if not r.ok then
					if r.error == "denied" then
						H.denied(io, "cat", Vfs.tilde(r.path, env.vfs.home), r.need or 1, "fs:" .. r.path)
					else
						io.err("cat: " .. target .. ": no such file or directory")
					end
					continue
				end
				local node = r.node
				if node.kind == "dir" then
					io.err("cat: " .. target .. ": is a directory")
					continue
				end
				if (node.clearance or 1) > s.clearance then
					H.denied(io, "cat", Vfs.tilde(abs, env.vfs.home), node.clearance or 1, "fs:" .. abs)
					continue
				end
				if node.binary then
					io.err("cat: " .. target .. ": binary executable (run it by name)")
					continue
				end
				local text = env.vfs:read(node, H.fsContext(env))
				if Util.startsWith(text, "@doc:") then
					H.printDocument(string.sub(text, 6), env, io)
				elseif Util.startsWith(text, "@puzzle:") then
					H.printPuzzle(string.sub(text, 9), env, io)
				else
					local shown = node.corrupted and H.corrupt(text, abs) or text
					for _, l in ipairs(Util.split(shown, "\n")) do
						io.out(l, node.corrupted and "dim" or "normal")
					end
					if node.corrupted then
						io.out("cat: " .. target .. ": " .. math.floor(#text * 0.07 + 0.5) .. " bytes failed parity", "warn")
					end
				end
				io.intent({ type = "flag", flag = "read:" .. Vfs.tilde(abs, env.vfs.home) })
			end
		end,
	},
	{
		name = "clear",
		usage = "clear",
		summary = "clear the screen (also Ctrl+L)",
		run = function(_args, _env, io)
			io.effect({ type = "clear" })
		end,
	},
	{
		name = "history",
		usage = "history",
		summary = "your command history",
		run = function(_args, env, io)
			local h = env.history
			local from = math.max(1, #h - 39)
			for i = from, #h do
				io.out(padS(tostring(i), 4) .. "  " .. h[i])
			end
		end,
	},
	{
		name = "echo",
		usage = "echo <words>",
		summary = "print words",
		run = function(args, _env, io)
			io.out(table.concat(args, " "))
		end,
	},
	{
		name = "date",
		usage = "date",
		summary = "system date and time",
		detail = "Reports the master clock. The secondary reference is discarded.",
		run = function(args, env, io)
			local flags = H.Shell.splitFlags(args)
			if flags.clk2 then
				io.out(H.utc(env.s.time + 11040) .. " Z  (clk2, unverified)", "warn")
				io.intent({ type = "flag", flag = "secret:clk2" })
				return
			end
			io.out(H.utc(env.s.time) .. " Z  (master)")
		end,
	},
	{
		name = "uptime",
		usage = "uptime",
		summary = "link and host uptime",
		run = function(_args, env, io)
			local s = env.s
			local host = s.time - Util.utcMs(2019, 4, 30, 1, 0, 0)
			io.out("link " .. Util.elapsed(math.max(0, s.tick) * Data.TICK_MS) .. ", host up " .. math.floor(host / 86400000) .. " days since refit, load " .. math.floor(s.cpuLoad * 100 + 0.5) .. "%")
		end,
	},
	{
		name = "sysinfo",
		usage = "sysinfo",
		summary = "hardware inventory",
		run = function(_args, env, io)
			local s = env.s
			local mem = s.memUsedMiB / Data.MEM_TOTAL_MIB
			local function pct(v)
				return padS(tostring(math.floor(v * 100 + 0.5)), 3) .. "%"
			end
			local L, R = 40, 28
			local function edge(title, w)
				local t = " " .. title .. " "
				local left = (w - #t) // 2
				return "+" .. string.rep("-", left) .. t .. string.rep("-", w - left - #t) .. "+"
			end
			local function cell(text, w)
				return "| " .. pad(text, w - 2) .. " |"
			end
			local racks = {
				{ "RACK 11", { "CPU   16 x ARGUS-Q4 @ 3.2 GHz", "      " .. H.bar(s.cpuLoad, 20) .. " " .. pct(s.cpuLoad), "CLK   hydrogen maser (master)", "      clk2 secondary   [DISCARD]" } },
				{ "RACK 12", { "MEM   8 banks x 8 GiB ECC", "      " .. H.bar(mem, 12) .. " " .. pct(mem), "DISK  14 x 2 TB mirrored", "TAPE  3 drives, 1 retained" } },
				{ "RACK 13", { "LINK  T-01..T-14   crypt: Q4 channel", "INTEG " .. Util.fixed(s.integrity, 2) .. "%" } },
				{ "RACK 14", { "ARCHIVE  /ledger", "REGISTER sealed above C2" } },
			}
			local lines = {}
			if env.cols >= 74 then
				table.insert(lines, "ORRERY-1   ORRERY/K 7.3.1-q4   commissioned 1983-11-07, refit 2019-04-30")
				local rule = "+" .. string.rep("-", L) .. "+  +" .. string.rep("-", R) .. "+"
				for i = 1, #racks, 2 do
					local a, b = racks[i], racks[i + 1]
					table.insert(lines, edge(a[1], L) .. "  " .. edge(b[1], R))
					for j = 1, #a[2] do
						table.insert(lines, cell(a[2][j] or "", L) .. "  " .. cell(b[2][j] or "", R))
					end
					table.insert(lines, rule)
				end
			else
				table.insert(lines, "ORRERY-1   ORRERY/K 7.3.1-q4")
				table.insert(lines, "commissioned 1983-11-07, refit 2019-04-30")
				for _, rk in ipairs(racks) do
					table.insert(lines, edge(rk[1], L))
					for _, r in ipairs(rk[2]) do
						table.insert(lines, cell(r, L))
					end
				end
				table.insert(lines, "+" .. string.rep("-", L) .. "+")
			end
			for i, l in ipairs(lines) do
				io.out(l, i == 1 and "hi" or "normal")
			end
		end,
	},
	{
		name = "clearance",
		usage = "clearance [request]",
		summary = "your standing, or request review",
		run = function(args, env, io)
			local s = env.s
			local st = H.Engine.standing(s)
			if args[1] == "request" then
				if s.review then
					return io.out("review for " .. lvl(s.review.level) .. " already open.", "dim")
				end
				if not st.next then
					return io.out("no further clearance exists.", "dim")
				end
				if not st.unmet then
					return io.out("no criteria published for " .. lvl(st.next) .. ". await instruction.", "dim")
				end
				if #st.unmet > 0 then
					return io.err("request refused: " .. #st.unmet .. " criteria outstanding for " .. lvl(st.next) .. ".")
				end
				io.intent({ type = "clearance/request" })
				io.out("review requested for " .. lvl(st.next) .. ". AXIOM will respond.", "hi")
				return
			end
			if #args > 0 then
				return io.err("usage: clearance [request]")
			end
			io.out("current   " .. lvl(s.clearance), "hi")
			if not st.next then
				return io.out("next      none")
			end
			io.out("next      " .. lvl(st.next))
			if s.review then
				io.out("review    in progress", "warn")
			end
			if not st.met then
				return io.out("criteria  not published", "dim")
			end
			for i = 1, #st.met do
				io.out("  [x] criterion " .. i .. " satisfied")
			end
			for _, r in ipairs(st.unmet) do
				io.out("  [ ] " .. r.hint, "dim")
			end
			if #st.unmet == 0 and not s.review then
				io.out("all criteria met. run 'clearance request'.", "hi")
			end
		end,
	},
	{
		name = "archive",
		usage = "archive <words> | archive read <case>",
		summary = "search or read the archive",
		completes = "doc",
		run = function(args, env, io)
			if #args == 0 then
				return io.err("usage: archive <words> | archive read <case>")
			end
			if args[1] == "read" then
				if not args[2] then
					return io.err("usage: archive read <case>")
				end
				H.printDocument(args[2], env, io)
				return
			end
			local hits = Archive.search(table.concat(args, " "), env.s)
			if #hits == 0 then
				return io.out("no matching cases.", "dim")
			end
			io.out(#hits .. " case" .. (#hits == 1 and "" or "s") .. ":", "dim")
			for i = 1, math.min(12, #hits) do
				local h = hits[i]
				io.out(h.doc.id .. "  C" .. h.doc.clearance .. "  " .. h.doc.title .. (h.readable and "" or "  [SEALED]"), h.readable and "normal" or "dim")
				if h.excerpt then
					io.out("    " .. h.excerpt, "dim")
				end
			end
			if #hits > 12 then
				io.out(#hits - 12 .. " more; narrow the search.", "dim")
			end
		end,
	},
	{
		name = "open",
		usage = "open <program> [subject]",
		summary = "launch a program",
		detail = "This handheld link runs the terminal only. Programs are mapped to their commands:\n  archive -> archive read, mail -> mail, ops -> ops, klog -> klog,\n  decrypt -> decrypt, sigan -> sigan, netmon/netmap -> netstat",
		run = function(args, env, io)
			local q = string.lower(args[1] or "")
			local map = {
				archive = "archive read",
				ledgerd = "archive read",
				mail = "mail",
				ops = "ops",
				klog = "klog",
				klogd = "klog",
				decrypt = "decrypt",
				cryptd = "decrypt",
				sigan = "sigan",
				netmap = "netstat -n",
				netmon = "netstat",
				diag = "ps",
				sysstat = "status",
				logview = "ls /var/log/archive",
			}
			if q == "" then
				io.out("programs on this link (run the command shown):", "dim")
				for _, k in ipairs({ "archive", "mail", "ops", "klog", "decrypt", "sigan", "netmap", "netmon", "diag", "logview" }) do
					io.out("  " .. pad(k, 10) .. " " .. map[k])
				end
				return
			end
			local cmd = map[q]
			if not cmd then
				return io.err("open: " .. q .. ": no such program")
			end
			local line = cmd .. (args[2] and (" " .. args[2]) or "")
			io.out("open: no display on this link; running '" .. line .. "'", "dim")
			io.effect({ type = "run", line = line })
		end,
	},
	{
		name = "reboot",
		usage = "reboot [--purge <operator>]",
		summary = "restart the terminal link",
		detail = "--purge <your operator id>  erase this terminal's operator record and re-enrol",
		run = function(args, env, io)
			local flags, rest = H.Shell.splitFlags(args)
			if flags.purge then
				if string.upper(rest[1] or "") ~= env.s.operator then
					io.err("reboot: --purge erases your identity, clearance and discoveries.")
					io.out("confirm with: reboot --purge " .. env.s.operator, "dim")
					return
				end
				io.out("purging operator record...", "warn")
				io.effect({ type = "purge" })
				return
			end
			io.out("link going down for reboot", "hi")
			io.effect({ type = "reboot" })
		end,
	},
	{
		name = "logout",
		usage = "logout",
		summary = "end the session",
		run = function(_args, _env, io)
			io.err("logout: refused. sessions on T-11 end at the Directorate's discretion.")
		end,
	},
	{
		name = "sudo",
		usage = "sudo <command>",
		summary = "run as another user",
		run = function(_args, env, io)
			io.err(string.lower(env.s.operator) .. " is not in the sudoers file. This incident will be reported.")
			io.intent({ type = "access/denied", target = "sudo" })
		end,
	},
	-- ---- undocumented ----
	{
		name = "ping",
		usage = "ping <host>",
		summary = "test reachability",
		secret = true,
		run = function(args, env, io)
			local host = args[1]
			if not host then
				return io.err("usage: ping <host>")
			end
			io.intent({ type = "flag", flag = "cmd:ping" })
			if host == "0" or host == "clk2" then
				for i = 0, 2 do
					io.out("reply from " .. host .. ": seq=" .. i .. " time=-11040.00" .. i .. " ms", "warn")
				end
				io.out("3 sent, 3 received before they were sent", "dim")
				io.intent({ type = "flag", flag = "secret:ping0" })
				return
			end
			if host == "orrery-1" or host == "localhost" then
				local h = Util.fnv1a(tostring(env.s.tick))
				for i = 0, 2 do
					io.out("reply from " .. host .. ": seq=" .. i .. " time=0." .. (40 + bit32.rshift(h, i * 3) % 50) .. " ms")
				end
				return
			end
			io.err("ping: " .. host .. ": unknown host")
		end,
	},
	{
		name = "listen",
		usage = "listen",
		summary = "monitor the raw carrier",
		secret = true,
		run = function(_args, _env, io)
			io.out("tuning 4.1 MHz ... carrier present", "dim")
			io.out("  __    __    __    __    __    __    __    __    __    __")
			io.out(" /  \\__/  \\__/  \\__/  \\__/  \\__/  \\__/  \\__/  \\__/  \\__/  \\_")
			io.out("carrier leads reference by 11.040 s. nothing has keyed yet.", "warn")
			io.intent({ type = "flag", flag = "cmd:listen" })
		end,
	},
}

return COMMANDS
