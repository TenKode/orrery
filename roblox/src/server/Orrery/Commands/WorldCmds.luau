--!nocheck
-- Commands for the living world: mail, operations, the kernel log, sessions and the override.

local H = require(script.Parent.Common)
local Util = H.Util
local Data = H.Data
local World = H.World

local topo = Data.topo
local pad = Util.padEnd

local function day(ms)
	return string.sub(Util.isoDate(ms), 6, 10)
end

local function findMail(s, handle)
	local h = string.lower(handle)
	return Util.find(s.world.mail, function(m)
		return World.mailHandle(m) == h
	end)
end

local function printMail(m, s, io)
	local from = m.kind == "sent" and s.operator or World.sender(m)
	io.out("From:    " .. from .. (m.kind == "warden" and "" or (" <" .. m.from .. ">")), m.kind == "warden" and "warn" or "hi")
	io.out("To:      " .. (m.to == "all" and "all staff" or m.to), "dim")
	io.out("Date:    " .. Util.stamp(m.stamp) .. " Z" .. (m.stamp > m.time and "   (header later than delivery)" or ""), "dim")
	io.out("Subject: " .. m.subject, "hi")
	io.out("")
	for _, l in ipairs(Util.split(m.body, "\n")) do
		io.out(l)
	end
	io.out("")
	if not m.direct and m.kind ~= "sent" then
		io.out("copied to " .. s.operator .. " by distribution list", "dim")
	end
end

local function opLine(op)
	local done = #Util.filter(op.objectives, function(o)
		return o.done
	end)
	local flag = op.compromised and " COMPROMISED" or op.cut and " NO COMMS" or ""
	return pad(op.codename, 14) .. " " .. pad(op.dept, 11) .. " " .. pad(op.phase, 10) .. " " .. pad(topo.nodes[op.node].id, 11) .. " " .. done .. "/" .. #op.objectives .. flag
end

return {
	{
		name = "mail",
		usage = "mail [-a|-s] [message] | mail reply <message> <text>",
		summary = "read your mail",
		detail = "With no argument, lists mail addressed to you, newest first.\n-a         include traffic you were copied on\n-s         list replies you have sent\nmessage    the handle shown in the list, e.g. mail welcome\nreply      answer a message: mail reply welcome understood.",
		completes = "mail",
		run = function(args, env, io)
			local s = env.s
			if args[1] == "reply" then
				local handle = args[2]
				local text = Util.trim(table.concat(table.move(args, 3, #args, 1, {}), " "))
				if not handle or text == "" then
					return io.err("usage: mail reply <message> <text>")
				end
				local m = findMail(s, handle)
				if not m then
					return io.err("mail: " .. handle .. ": no such message")
				end
				if m.kind == "sent" then
					return io.err("mail: that is your own reply")
				end
				io.intent({ type = "mail/reply", id = m.id, text = text })
				if m.kind == "warden" and s.clearance < 4 then
					return io.err("maild: reply undeliverable: sender has no route")
				end
				if m.kind == "warden" then
					io.out("maild: delivered to UNREG-0 via the T-11 channel key.", "warn")
				else
					io.out("maild: reply filed for " .. World.sender(m) .. ". no response expected.", "dim")
				end
				return
			end
			if table.find(args, "-s") then
				local sent = {}
				for i = #s.world.mail, 1, -1 do
					if s.world.mail[i].kind == "sent" then
						table.insert(sent, s.world.mail[i])
					end
				end
				if #sent == 0 then
					return io.out("you have not replied to anything.", "dim")
				end
				for i = 1, math.min(20, #sent) do
					local m = sent[i]
					io.out("  " .. pad(World.mailHandle(m), 14) .. " " .. day(m.stamp) .. " " .. Util.hm(m.stamp) .. "  to " .. pad(m.to, 12) .. " " .. m.subject)
				end
				return
			end
			local arg = Util.find(args, function(a)
				return string.sub(a, 1, 1) ~= "-"
			end)
			if arg then
				local m = findMail(s, arg)
				if not m then
					return io.err("mail: " .. arg .. ": no such message")
				end
				printMail(m, s, io)
				if m.kind ~= "sent" and s.flagSet["replied:" .. m.id] then
					io.out("you replied to this message.", "dim")
				elseif m.kind ~= "sent" then
					io.out("answer with 'mail reply " .. World.mailHandle(m) .. " <text>'", "dim")
				end
				io.intent({ type = "mail/read", id = m.id })
				return
			end
			local all = table.find(args, "-a") ~= nil
			local list = {}
			for i = #s.world.mail, 1, -1 do
				local m = s.world.mail[i]
				if m.kind ~= "sent" and (all or m.direct) then
					table.insert(list, m)
				end
			end
			if #list == 0 then
				return io.out(all and "no mail." or "no mail addressed to you. 'mail -a' shows copied traffic.", "dim")
			end
			local narrow = env.cols < 64
			for i = 1, math.min(20, #list) do
				local m = list[i]
				local unread = not s.world.read[m.id]
				local head = (unread and "*" or " ") .. " " .. pad(World.mailHandle(m), 9) .. " " .. day(m.stamp) .. " " .. Util.hm(m.stamp)
				local from = Util.sub(pad(World.sender(m), narrow and 12 or 16), 1, narrow and 12 or 16)
				local tone = unread and (m.kind == "warden" and "warn" or "hi") or "normal"
				if narrow then
					io.out(head .. " " .. from, tone)
					io.out("            " .. m.subject, "dim")
				else
					io.out(head .. "  " .. from .. " " .. m.subject, tone)
				end
			end
			if #list > 20 then
				io.out(#list - 20 .. " older", "dim")
			end
			io.out("read with 'mail <handle>'", "dim")
		end,
	},
	{
		name = "ops",
		usage = "ops [operation]",
		summary = "operations board",
		detail = "With no argument, lists live operations and active alerts.\noperation  a codename (or its first word) for the comms log",
		run = function(args, env, io)
			local s = env.s
			local w = s.world
			local q = string.upper(table.concat(args, " "))
			if q ~= "" then
				local op = Util.find(w.ops, function(o)
					return o.codename == q or Util.split(o.codename, " ")[1] == q
				end)
				if not op then
					return io.err("ops: " .. q .. ": no live operation by that name")
				end
				io.out(op.codename .. "   " .. op.dept .. "   " .. op.phase .. (op.compromised and "   COMPROMISED" or ""), op.compromised and "crit" or "hi")
				io.out(op.summary)
				io.out(string.format("lead %s, field position %.2f %.2f, radius %d km", Data.personName(op.lead), op.lat, op.lon, op.radiusKm), "dim")
				io.out("")
				for _, o in ipairs(op.objectives) do
					io.out("  [" .. (o.done and "x" or " ") .. "] " .. o.text, o.done and "normal" or "dim")
				end
				io.out("")
				for i = math.max(1, #op.comms - 9), #op.comms do
					local c = op.comms[i]
					io.out("  " .. Util.hm(c.time) .. "  " .. pad(c.from, 10) .. " " .. c.text, "dim")
				end
				if op.cut then
					io.out("  -- carrier lost --", "warn")
				end
				return
			end
			local alerts = Util.filter(w.active, function(e)
				return e.kind ~= "anomaly" and e.kind ~= "unseal"
			end)
			if #alerts > 0 then
				io.out("ALERTS", "crit")
				for _, e in ipairs(alerts) do
					local left = math.max(0, math.floor((e.ends - s.tick) * Data.TICK_MS / 1000 + 0.5))
					local at = e.node and (" at " .. topo.nodes[e.node].id) or ""
					io.out("  " .. string.upper(e.kind) .. at .. ", since " .. Util.hm(e.startedAt) .. " Z" .. (e.kind == "lockdown" and (", " .. left .. " s to review") or ""), e.major and "crit" or "warn")
				end
				io.out("")
			end
			local function tone(op)
				return op.compromised and "crit" or op.cut and "warn" or op.phase == "CLOSED" and "dim" or "normal"
			end
			if env.cols < 64 then
				for _, op in ipairs(w.ops) do
					local done = #Util.filter(op.objectives, function(o)
						return o.done
					end)
					io.out(pad(op.codename, 14) .. " " .. op.phase .. (op.compromised and " !" or op.cut and " (no comms)" or ""), tone(op))
					io.out("  " .. op.dept .. " at " .. topo.nodes[op.node].id .. ", " .. done .. "/" .. #op.objectives .. " done", "dim")
				end
			else
				io.out(pad("OPERATION", 14) .. " " .. pad("DEPT", 11) .. " " .. pad("PHASE", 10) .. " " .. pad("SITE", 11) .. " OBJ", "dim")
				for _, op in ipairs(w.ops) do
					io.out(opLine(op), tone(op))
				end
			end
			io.out("")
			local latest = w.incidents[#w.incidents]
			io.out(#w.incidents .. " incident reports on file; latest " .. (latest and latest.id or "none") .. ". read with 'archive read <case>'", "dim")
		end,
	},
	{
		name = "klog",
		usage = "klog [-n <lines>] [source]",
		summary = "kernel log",
		detail = "Shows the most recent kernel log lines (20 by default).\nsource   only lines from one daemon, e.g. klog axiomd",
		run = function(args, env, io)
			local s = env.s
			local count, src = 20, nil
			local i = 1
			while i <= #args do
				if args[i] == "-n" and args[i + 1] then
					count = math.clamp(tonumber(args[i + 1]) or 20, 1, 200)
					i += 1
				else
					src = string.lower(args[i])
				end
				i += 1
			end
			local lines = {}
			for k = #s.log, 1, -1 do
				local l = s.log[k]
				if not src or l.src == src then
					table.insert(lines, 1, l)
					if #lines >= count then
						break
					end
				end
			end
			if #lines == 0 then
				return io.out("klog: nothing logged" .. (src and (" by " .. src) or ""), "dim")
			end
			for _, l in ipairs(lines) do
				io.out(Util.hms(l.time) .. "  " .. pad(l.src, 9) .. " " .. l.text, l.level == "crit" and "crit" or l.level == "warn" and "warn" or "dim")
			end
		end,
	},
	{
		name = "override",
		usage = "override <code>",
		summary = "end a lockdown",
		detail = "Accepted at any clearance while AXIOM holds the mainframe in lockdown.\nThe code is not issued to operators.",
		run = function(args, env, io)
			local code = args[1]
			if not code then
				return io.err("usage: override <code>")
			end
			local lock = World.hasActive(env.s, "lockdown")
			io.intent({ type = "override", code = code })
			if not lock then
				io.err("override: no locked action pending")
				io.out("attempt recorded by axiomd", "dim")
				return
			end
			if string.upper(code) == World.overrideCode(env.s.seed) then
				io.out("override accepted. lockdown lifted.", "hi")
				io.out("axiomd: the code you used was never issued. this has been noted.", "warn")
			else
				io.err("override rejected.")
				io.out("attempt recorded by axiomd", "dim")
			end
		end,
	},
	{
		name = "who",
		usage = "who",
		summary = "sessions on this host",
		secret = true,
		run = function(_args, env, io)
			local s = env.s
			local t = s.time - math.max(0, s.tick) * Data.TICK_MS
			io.out(pad(string.lower(s.operator), 16) .. " T-11   " .. Util.hm(t) .. "   (this session)")
			local intruder = World.hasActive(s, "intruder")
			if intruder then
				io.out(pad("?", 16) .. " T-11b  " .. Util.hm(intruder.startedAt) .. "   from UNREG-0, no credential", "crit")
			end
			local ghost = Util.find(s.world.active, function(e)
				return e.kind == "anomaly" and e.subject == "ghost-login"
			end)
			if ghost then
				io.out(pad("mreyes", 16) .. " T-11c  02:51   account retired 2026-11-02", "warn")
			end
			io.out(pad("warden", 16) .. " T-11   03:11   idle 11s", "dim")
			io.intent({ type = "flag", flag = "cmd:who" })
		end,
	},
}
