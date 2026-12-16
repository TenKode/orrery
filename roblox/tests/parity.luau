-- Checks that the port prints what the web build prints for commands whose output does not
-- depend on the simulation: every archive case at UMBRA, static files, help and search.
-- The expected text is recorded from the web build by tools/export-parity.ts.

local Session = module("server/Orrery/Session")
local Util = module("server/Orrery/Util")
local expected = module("fixtures/parity")

-- Deliberate differences, each for a reason given in the PR.
local DIFFERENT = {
	-- The web build opens a graphical workbench; the port has text tools.
	["archive read PER-2019-0412"] = "decrypt",
	["man decrypt"] = "text bench flags replace the workbench",
	-- More commands than the web build (klog, sigan, ...) widen the help column.
	["help"] = "wider column",
	["man open"] = "programs map to commands",
	-- The port names the text tool where the web build names a program.
	["cat /home/oqc-tr-164-16/notes.txt"] = "no Archive program",
	["cat /ledger/docs/PER-2019-0412.txt"] = "decrypt",
	["cat /var/spool/sight/carrier-0011.raw"] = "points at decrypt --scope",
}

local passed, failed = 0, 0
local sess = Session.new({
	operator = "OQC-TR-164-16",
	seed = 4242,
	session = 2, -- Session.new counts this link, as the web build's boot does: 3 on both sides
	firstContact = Util.utcMs(2026, 12, 14, 9),
	clearance = 5,
	flags = { "clearance:2", "clearance:3", "clearance:4", "clearance:5" },
}, { now = Util.utcMs(2026, 12, 15, 22) })
sess.cols = 200

for _, e in ipairs(expected) do
	local r = sess:run(e.cmd)
	local t = {}
	for _, l in ipairs(r.lines) do
		table.insert(t, l.text)
	end
	local got = table.concat(t, "\n")
	if got == e.out or DIFFERENT[e.cmd] then
		passed += 1
	else
		failed += 1
		local a, b = string.split(e.out, "\n"), string.split(got, "\n")
		for i = 1, math.max(#a, #b) do
			if a[i] ~= b[i] then
				print("FAIL: " .. e.cmd .. " differs at line " .. i .. "\n  web:  " .. tostring(a[i]) .. "\n  port: " .. tostring(b[i]))
				break
			end
		end
	end
end

print(string.format("%d passed, %d failed", passed, failed))
if failed > 0 then
	error("tests failed")
end
