-- Plays ORRERY end to end from the terminal, as the web build's story test does:
-- CINDER to UMBRA and LACUNA, using only commands an operator could type plus the passage of time.
-- Run with: npm run roblox:test (bundles the server modules, then runs the stock luau CLI).

local Session = module("server/Orrery/Session")
local Engine = module("server/Orrery/Engine")
local Data = module("server/Orrery/Data")
local Util = module("server/Orrery/Util")

local passed, failed = 0, 0
local function check(cond, what, detail)
	if cond then
		passed += 1
	else
		failed += 1
		print("FAIL: " .. what .. (detail and ("\n" .. detail) or ""))
	end
end

local function text(sess, line)
	local r = sess:run(line)
	local out = {}
	for _, l in ipairs(r.lines) do
		table.insert(out, l.text)
	end
	return table.concat(out, "\n"), r
end

local function contains(hay, needle)
	return string.find(hay, needle, 1, true) ~= nil
end

local function step(sess, n)
	Engine.step(sess.s, n)
end

local function grant(sess, level)
	local req = text(sess, "clearance request")
	check(contains(req, "review requested"), "review for C" .. level, req .. "\n" .. text(sess, "clearance"))
	step(sess, 600)
	check(sess.s.clearance == level, "granted C" .. level, "clearance is " .. sess.s.clearance)
end

-- ---------------------------------------------------------------- utilities
check(Util.fnv1a("hello") == 1335831723, "fnv1a matches the web build", tostring(Util.fnv1a("hello")))
local r = Util.Rng(42)
local v = r:next()
check(math.abs(v - 0.6011037519201636) < 1e-12, "mulberry32 matches the web build", tostring(v))
check(Util.stamp(Util.utcMs(1983, 10, 14, 2, 51, 6)) == "1983-10-14 02:51:06", "utc formatting", Util.stamp(Util.utcMs(1983, 10, 14, 2, 51, 6)))
check(Engine.validOperator(Engine.formatOperator("KV", 417)), "operator check digits")
check(Util.cleanText("ls\0 -l\n", 512) == "ls  -l ", "control characters become spaces", Util.cleanText("ls\0 -l\n", 512))
check(Util.cleanText("a\255b", 512) == "a?b", "invalid UTF-8 replaced", Util.cleanText("a\255b", 512))
check(Util.cleanText("\226\150\136\226\150\136", 4) == "\226\150\136", "cut on a character boundary")
check(Util.cleanText("\237\160\128x", 512) == "?x" or Util.cleanText("\237\160\128x", 512) == "???x", "surrogates refused", Util.cleanText("\237\160\128x", 512))
check(utf8.len(Util.cleanText("\240\159\152\128 ok \192\128", 512)) ~= nil, "output is always valid UTF-8")
check(Engine.formatOperator("KV", 417) == "OQC-KV-417-66", "operator id format", Engine.formatOperator("KV", 417))

-- ---------------------------------------------------------------- C1 to C2
local now = Util.utcMs(2026, 12, 16, 20, 0, 0)
local sess = Session.new(nil, { seedSource = 123456, now = now })
check(sess.firstLink, "a new operator is enrolled")
local op = sess.s.operator
check(Engine.validOperator(op), "enrolled id validates", op)

local help = text(sess, "help")
check(contains(help, "commands available at C1 CINDER"), "help lists commands", help)
check(not contains(help, "tallow"), "secret commands stay out of help")
check(contains(text(sess, "tallow"), "command not found"), "tallow does not exist below C4")
check(contains(text(sess, "connect KV"), "permission denied"), "connect needs ASH")

local ls = text(sess, "ls -a")
check(contains(ls, ".handover"), "ls -a shows the handover note", ls)
check(contains(text(sess, "cat .handover"), "they gave you my desk"), "handover reads")
check(contains(text(sess, "cat /var/log/boot.log"), "still here. you are early."), "boot log has the future line")
check(contains(text(sess, "cat /home/mreyes/dates.txt"), "permission denied"), "reyes home is sealed")
local search = text(sess, "archive orientation")
check(contains(search, "GEN-0000-0001"), "archive search", search)
local n = 0
for _, d in ipairs(Data.documents) do
	if d.clearance == 1 and n < 3 then
		local t = text(sess, "archive read " .. d.id)
		check(contains(t, d.id), "read " .. d.id)
		n += 1
	end
end
check(contains(text(sess, "cat /etc/hosts"), "SIGHT-KV"), "hosts lists the stations")
check(contains(text(sess, "status"), "integrity"), "status")
check(contains(text(sess, "ps"), "wardend"), "ps lists wardend")
check(contains(text(sess, "netstat"), "ORRERY network"), "netstat")
check(contains(text(sess, "sysinfo"), "RACK 11"), "sysinfo")
check(contains(text(sess, "date --clk2"), "clk2, unverified"), "date --clk2")
check(contains(text(sess, "ping 0"), "before they were sent"), "ping 0")
check(contains(text(sess, "cat /tmp/clk2d.core"), "failed parity"), "corrupted file")
local comp = sess:complete("clearan")
check(comp.input == "clearance ", "tab completes commands", comp.input)
comp = sess:complete("cat /var/lo")
check(comp.input == "cat /var/log/", "tab completes paths", comp.input)
grant(sess, 2)
check(contains(text(sess, "help"), "decrypt"), "ASH opens decrypt")

-- ---------------------------------------------------------------- C2 to C3
local sub = Data.puzzleById("sub-hl")
check(contains(text(sess, "decrypt /var/spool/sight/hl-0412.sub"), "Station HL duty note"), "decrypt shows the brief")
check(contains(text(sess, "decrypt hl-0412.sub --freq"), "letter counts"), "frequency tool")
check(contains(text(sess, "decrypt hl-0412.sub --try " .. sub.alphabet), "QUIET HEADER"), "--try previews")
check(contains(text(sess, "decrypt /var/spool/sight/hl-0412.sub ABCDEFGHIJKLMNOPQRSTUVWXYZ"), "does not decrypt"), "wrong substitution")
check(contains(text(sess, "decrypt /var/spool/sight/hl-0412.sub " .. sub.alphabet), "plaintext recovered"), "substitution solved")
check(contains(text(sess, "cat /var/spool/sight/hl-0412.sub"), "decrypted copy"), "solved file reads plain")
local conn = text(sess, "connect KV")
check(contains(conn, "Station KV"), "connect KV", conn)
local tr = text(sess, "trace SIGHT-HL")
check(contains(tr, "hops"), "trace", tr)
local read = 0
for _, d in ipairs(Data.documents) do
	if d.clearance <= 2 and read < 8 then
		text(sess, "archive read " .. d.id)
		read += 1
	end
end
grant(sess, 3)

-- ---------------------------------------------------------------- C3 to C4
check(contains(text(sess, "decrypt PER-2019-0412 HORNVIK"), "plaintext recovered"), "vigenere solved")
local rot = Data.puzzleById("rotor-tallow")
check(contains(text(sess, "decrypt /ledger/foundry/tallow-tx.rot --try 7 11 4"), "QUIET HEADER FOUNDRY"), "rotor preview")
check(contains(text(sess, "decrypt /ledger/foundry/tallow-tx.rot " .. table.concat(rot.rotors, " ")), "plaintext recovered"), "rotor solved")
text(sess, "archive read INT-1990-0102")
local siganOut = text(sess, "sigan fix")
check(contains(siganOut, "ORRERY-1"), "direction finding lands on ORRERY-1", siganOut)
check(contains(text(sess, "sigan PRC-1983-0001"), "11.040 s"), "waveform view")

local breach = nil
for _ = 1, 60 do
	breach = Engine.World.hasActive(sess.s, "breach")
	if breach then
		break
	end
	step(sess, 60)
end
check(breach ~= nil, "a breach arrives at GRAPHITE")
if breach then
	check(contains(text(sess, "kill " .. breach.pid), "SIGTERM"), "kill the breach process")
	step(sess, 4)
end
check(sess.s.flagSet["contained:breach"], "breach contained")
grant(sess, 4)

-- ---------------------------------------------------------------- C4 to C5
check(contains(text(sess, "lacuna"), "command not found"), "lacuna does not exist below C5")
check(contains(text(sess, "tallow"), "LACUNA"), "tallow points at LACUNA")
text(sess, "archive read RES-2009-0007")
text(sess, "archive read AXM-2009-1130")
local scopeOut = text(sess, "decrypt carrier-0011.raw --scope 0.8 0.5")
check(contains(scopeOut, "keyed reads as"), "scope renders", scopeOut)
print("  (scope at 0.8/0.5 reads: " .. (string.match(scopeOut, "keyed reads as: ([^\n]*)") or "?") .. ")")
local drift = text(sess, "sigan drift PRC-1983-0001")
check(contains(drift, "line driver in this terminal"), "drift match names T-11", drift)
check(contains(text(sess, "sigan drift PRC-1997-0012"), "matches no equipment"), "1997 capture matches nothing")
check(contains(text(sess, "decrypt /var/spool/sight/carrier-0011.raw ANSWER"), "plaintext recovered"), "signal solved")
check(contains(text(sess, "decrypt /tmp/core.1104 3"), "does not decrypt"), "wrong block")
check(contains(text(sess, "decrypt /tmp/core.1104 --sums"), "MISMATCH"), "sums tool")
check(contains(text(sess, "decrypt /tmp/core.1104 --hint"), "hint 1"), "hint")
check(contains(text(sess, "decrypt /tmp/core.1104 7"), "plaintext recovered"), "checksum solved")

local warden = nil
for _ = 1, 60 do
	warden = Util.find(sess.s.world.mail, function(m)
		return m.kind == "warden"
	end)
	if warden then
		break
	end
	step(sess, 120)
end
check(warden ~= nil, "WARDEN has written")
if warden then
	local handle = Engine.World.mailHandle(warden)
	check(contains(text(sess, "mail " .. handle), "From:"), "read WARDEN's mail")
	check(contains(text(sess, "mail reply " .. handle .. " who are you"), "UNREG-0"), "answer WARDEN")
	for k = 1, 6 do
		text(sess, "mail reply " .. handle .. " again " .. k)
	end
	local kept = 0
	for _, f in ipairs(sess.s.flags) do
		if Util.startsWith(f, "sent:" .. handle .. ":") then
			kept += 1
		end
	end
	check(kept == 3, "repeat replies are bounded in the saved record", tostring(kept))
end
step(sess, 80)
check(Util.find(sess.s.world.mail, function(m)
	return m.id == "m:warden4"
end) ~= nil, "WARDEN answers")
grant(sess, 5)

-- ---------------------------------------------------------------- LACUNA
local _, opened = text(sess, "lacuna")
check(#opened.effects == 1 and opened.effects[1].type == "lacuna", "lacuna hands over the display")
check(contains(text(sess, "cat /ledger/.lacunae/open.list"), "OPEN    no echo"), "lacuna list open")
local sent = sess:sendLacuna("the clock is right. trust it.")
check(sent.ok and sent.text == "THE CLOCK IS RIGHT. TRUST IT.", "precursor sent", tostring(sent.text))
check(contains(text(sess, "lacuna"), "received 1986-02-11 02:51:06 Z: THE CLOCK IS RIGHT. TRUST IT."), "lacuna remembers")
check(string.match(text(sess, "cat /ledger/.lacunae/open.list"), "PRC%-1986%-0007.-CLOSED") ~= nil, "oldest lacuna closed")
check(not sess:sendLacuna("again").ok or Engine.World.lacunaMessage(sess.s) == "THE CLOCK IS RIGHT. TRUST IT.", "sent once")
check(contains(text(sess, "archive read " .. module("server/Orrery/Archive").selfCase(op)), "precursor sent from T-11"), "dossier records it")

-- ---------------------------------------------------------------- every piece of lore opens at UMBRA
local Documents = module("server/Orrery/Content/Documents")
local badDocs = {}
for _, d in ipairs(Documents) do
	local out = text(sess, "archive read " .. d.id)
	if contains(out, "internal fault") or not contains(out, d.id) then
		table.insert(badDocs, d.id)
	end
end
check(#badDocs == 0, "all " .. #Documents .. " archive documents open at C5", table.concat(badDocs, ", "))
local badFiles, files = {}, 0
local function walk(dir, path)
	for _, c in ipairs(sess.vfs:list(dir, true, sess.s.flagSet)) do
		local p = (path == "/" and "" or path) .. "/" .. c.name
		if c.kind == "dir" then
			if (c.clearance or 1) <= sess.s.clearance then
				walk(c, p)
			end
		elseif (c.clearance or 1) <= sess.s.clearance then
			files += 1
			local out = text(sess, "cat " .. p)
			if contains(out, "internal fault") then
				table.insert(badFiles, p)
			end
		end
	end
end
walk(sess.vfs.root, "/")
check(files > 40 and #badFiles == 0, "every file in the tree reads at C5 (" .. files .. " files)", table.concat(badFiles, ", "))

-- ---------------------------------------------------------------- persistence round trip
local rec = sess:record()
local again = Session.new(rec, { now = now + 3600000, absentMs = 10 * 60000 })
check(again.s.operator == op and again.s.clearance == 5, "record round trip")
check(again.s.session == rec.session + 1, "session count advances")
check(Util.find(again.s.world.mail, function(m)
	return m.id == "m:warden4"
end) ~= nil, "story mail survives sessions")
check(contains(text(again, "mail -s"), "UNREG-0"), "sent replies survive sessions")
local notes = again:drainNotices()
check(#notes >= 1, "absence is reported", tostring(#notes))

-- ---------------------------------------------------------------- lockdown
local lock = Session.new({ operator = op, seed = 77, session = 4, firstContact = now - 86400000, clearance = 3, flags = {} }, { now = now })
Engine.dispatch(lock.s, { type = "event/force", kind = "lockdown" })
check(contains(text(lock, "ls"), "restricted during lockdown"), "lockdown restricts the terminal")
check(contains(text(lock, "override XX-0000"), "rejected"), "wrong override")
local code = Engine.World.overrideCode(lock.s.seed)
check(contains(text(lock, "override " .. code), "lockdown lifted"), "override lifts lockdown")

-- ---------------------------------------------------------------- forced events
local ev = Session.new({ operator = op, seed = 555, session = 5, firstContact = now - 86400000, clearance = 3, flags = {} }, { now = now })
check(contains(text(ev, "connect UNREG-0"), "unknown host"), "UNREG-0 hidden until it speaks")
Engine.dispatch(ev.s, { type = "event/force", kind = "unknown-node" })
step(ev, 2)
local un = text(ev, "connect UNREG-0")
check(contains(un, "mirrored 3 files"), "UNREG-0 answers", un)
check(contains(text(ev, "cat ~/recv/README"), "Neither did I"), "recv files appear")
Engine.dispatch(ev.s, { type = "event/force", kind = "instability" })
local ecc = Engine.World.hasActive(ev.s, "instability")
check(ecc and contains(text(ev, "ps"), "ecc_retry"), "memory fault shows in ps")
text(ev, "kill ecc_retry")
step(ev, 2)
check(not Engine.World.hasActive(ev.s, "instability"), "memory fault contained by kill")
check(contains(text(ev, "ops"), "incident reports on file"), "ops board")
local filed = ev.s.world.incidents[#ev.s.world.incidents]
check(filed and contains(text(ev, "archive read " .. filed.id), "ecc_retry terminated"), "incident report readable")
Engine.dispatch(ev.s, { type = "event/force", kind = "transmission" })
local xmt = Engine.World.hasActive(ev.s, "transmission")
check(xmt ~= nil, "transmission starts")
step(ev, 500)
local ic = ev.s.world.intercepts[#ev.s.world.intercepts]
check(ic ~= nil and contains(text(ev, "archive read " .. ic.id), "Received at"), "intercept filed and readable", ic and text(ev, "archive read " .. ic.id))
Engine.dispatch(ev.s, { type = "event/force", kind = "intruder" })
check(contains(text(ev, "who"), "T-11b"), "who shows the second session")
check(contains(text(ev, "klog -n 5"), ":"), "klog prints")
check(#ev:drainNotices() > 0, "notices queued for the screen")

-- ---------------------------------------------------------------- long idle run
local idle = Session.new({ operator = op, seed = 99, session = 2, firstContact = now, clearance = 3, flags = {} }, { now = now })
local t0 = os.clock()
step(idle, 4 * 60 * 60 * 2) -- two hours
local dt = os.clock() - t0
check(#idle.s.log <= 800 and #idle.s.world.mail <= 120, "collections stay bounded")
print(string.format("  (two simulated hours: %.2f s, %.3f ms a tick, %d incidents, %d intercepts)", dt, dt * 1000 / 28800, #idle.s.world.incidents, #idle.s.world.intercepts))

for _, cmd in ipairs({ "help", "status", "whoami", "ls -l /", "netstat -n", "netstat -l", "ops", "mail -a", "klog", "ps -s cpu", "uptime", "history", "open", "decrypt", "sigan", "who", "listen" }) do
	local ok, out = pcall(text, idle, cmd)
	check(ok and not contains(out, "internal fault"), "runs cleanly: " .. cmd, tostring(out))
end

print(string.format("%d passed, %d failed", passed, failed))
if failed > 0 then
	error("tests failed")
end
