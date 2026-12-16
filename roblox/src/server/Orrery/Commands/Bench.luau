--!nocheck
-- The decryption bench and signal analysis, as terminal commands. In the browser these were
-- graphical programs; here every tool the bench offered has a text form.

local H = require(script.Parent.Common)
local Util = H.Util
local Data = H.Data
local Ciphers = H.Ciphers
local Vfs = H.Vfs
local Signals = require(script.Parent.Parent.Signals)

local pad, padS = Util.padEnd, Util.padStart

local DECRYPT_DETAIL = [[With no argument, lists the enciphered material you can reach.
A file path or an archive case number shows the material and its brief.

Give the answer after the file:
  substitution  the 26 cipher letters standing for A to Z, ? where unknown
  vigenere      the key
  rotor         three rotor settings, e.g. 3 14 9
  signal        the word the carrier keys
  checksum      the number of the bad block

Bench tools (nothing is logged until you answer):
  --freq                 letter counts in the ciphertext
  --try <candidate>      preview the text with a candidate answer
  --scope [filter] [threshold]   signal: filter 0-0.95, threshold 0-1
  --sums                 checksum: each block's sum against its stored checksum
  --hint                 ask AXIOM for a hint (noted for your review)]]

local function preview(p, attempt, width)
	local text
	if p.kind == "substitution" then
		text = Ciphers.applyMapping(Ciphers.substitutionCipher(p), attempt.mapping)
	elseif p.kind == "vigenere" then
		text = Ciphers.vigenere(Ciphers.vigenere(p.plain, p.key), attempt.key, true)
	elseif p.kind == "rotor" then
		text = Ciphers.rotor(Ciphers.rotorCipher(p), attempt.rotors, true)
	end
	return text and Util.wrap(string.sub(text, 1, 240), width) or {}
end

local function cipherText(p)
	if p.kind == "substitution" then
		return Ciphers.substitutionCipher(p)
	elseif p.kind == "vigenere" then
		return Ciphers.vigenere(p.plain, p.key)
	elseif p.kind == "rotor" then
		return Ciphers.rotorCipher(p)
	end
	return ""
end

local function scope(p, filter, threshold, env, io)
	local samples = Ciphers.signalSamples(p)
	local width = math.max(40, math.min(96, env.cols - 4))
	local smoothed = {}
	local y = 0
	local a = Util.clamp(1 - filter, 0.01, 1)
	for i, x in ipairs(samples) do
		y += a * (x - y)
		smoothed[i] = y
	end
	-- Rescale to the plot's -1..1 range: raw values sit around 0..1.
	local scaled = Util.map(smoothed, function(v)
		return Util.clamp(v * 1.6 - 0.8, -1, 1)
	end)
	local markers = {}
	local rows = Signals.plot(scaled, width, 8)
	local thrRow = math.clamp(math.floor((1 - (threshold * 1.6 - 0.8)) / 2 * 8) + 1, 1, 8)
	io.out(string.format("scope  filter %.2f  threshold %.2f  (%d samples, %d per unit)", filter, threshold, #samples, Ciphers.SIGNAL_RATE), "dim")
	for r, row in ipairs(rows) do
		if r == thrRow then
			row = string.gsub(row, " ", "-")
		end
		io.out("  |" .. row, r == thrRow and "warn" or "normal")
	end
	local keyed = Ciphers.demodulate(samples, filter, threshold)
	local line = table.create(width, "_")
	for x = 1, width do
		local i = math.floor((x - 0.5) / width * #keyed) + 1
		if keyed[i] then
			line[x] = "█"
		end
	end
	io.out("  |" .. table.concat(line), "hi")
	io.out("keyed reads as: " .. (Ciphers.readMorse(keyed) ~= "" and Ciphers.readMorse(keyed) or "(nothing)"), "hi")
	_ = markers
end

local function decryptList(env, io)
	local s = env.s
	io.out("enciphered material:", "dim")
	for _, p in ipairs(Data.puzzles) do
		local open = p.clearance <= s.clearance
		local solved = s.flagSet["solved:" .. p.id]
		local state = solved and "decrypted" or open and "open" or ("C" .. p.clearance)
		local tone = solved and "normal" or open and "hi" or "dim"
		if env.cols < 64 then
			io.out("  " .. (open and p.file or "(sealed)"), tone)
			io.out("    " .. p.kind .. ", " .. state, "dim")
		else
			io.out("  " .. pad(open and p.file or "(sealed)", 36) .. " " .. pad(p.kind, 13) .. " " .. state, tone)
		end
	end
end

return {
	{
		name = "decrypt",
		usage = "decrypt [file | case] [answer | --tool]",
		summary = "the decryption bench",
		detail = DECRYPT_DETAIL,
		minClearance = 2,
		completes = "path",
		run = function(args, env, io)
			local s = env.s
			local flags, rest = H.Shell.splitFlags(args)
			local arg = rest[1]
			if not arg then
				return decryptList(env, io)
			end
			local first = string.sub(arg, 1, 1)
			local abs = (string.find(arg, "/", 1, true) or first == "." or first == "~") and Vfs.normalize(arg, env.cwd, env.vfs.home) or arg
			local p = Data.puzzleForFile(abs)
			if not p then
				return io.err("decrypt: " .. arg .. ": not enciphered, or not a format the bench reads")
			end
			if p.clearance > s.clearance then
				return H.denied(io, "decrypt", p.file, p.clearance, "decrypt:" .. p.id)
			end
			local solved = s.flagSet["solved:" .. p.id]
			local width = H.wrapWidth(env)
			if flags.hint then
				local taken = s.flagSet["hint:" .. p.id .. ":2"] and 2 or s.flagSet["hint:" .. p.id .. ":1"] and 1 or 0
				local n = math.min(2, taken + 1)
				if taken < 2 and not solved then
					io.intent({ type = "puzzle/hint", id = p.id })
				end
				for i = 1, n do
					io.out("hint " .. i .. ": " .. p.hints[i], i == n and "hi" or "dim")
				end
				if taken < 2 and not solved then
					io.out("axiomd: hint noted. your clearance review will take longer.", "dim")
				end
				return
			end
			if flags.freq then
				if p.kind ~= "substitution" and p.kind ~= "vigenere" and p.kind ~= "rotor" then
					return io.err("decrypt: --freq reads letter ciphers only")
				end
				local counts = Ciphers.letterCounts(cipherText(p))
				local letters = {}
				local max = 1
				for c, n in pairs(counts) do
					table.insert(letters, c)
					max = math.max(max, n)
				end
				table.sort(letters, function(a, b)
					if counts[a] ~= counts[b] then
						return counts[a] > counts[b]
					end
					return a < b
				end)
				io.out("letter counts, commonest first:", "dim")
				for _, c in ipairs(letters) do
					io.out("  " .. c .. "  " .. padS(tostring(counts[c]), 3) .. "  " .. string.rep("█", math.floor(counts[c] / max * 30 + 0.5)))
				end
				io.out("English runs E T A O I N S H R D L U, roughly.", "dim")
				return
			end
			if flags.sums then
				if p.kind ~= "checksum" then
					return io.err("decrypt: --sums reads checksummed dumps only")
				end
				for i, b in ipairs(Ciphers.checksumBlocks(p)) do
					local actual = 0
					for _, x in ipairs(b.bytes) do
						actual = (actual + x) % 256
					end
					local ok = actual == b.sum
					io.out(string.format("  block %2d  stored %02x  computed %02x  %s", i - 1, b.sum, actual, ok and "ok" or "MISMATCH"), ok and "dim" or "warn")
				end
				return
			end
			if flags.scope then
				if p.kind ~= "signal" then
					return io.err("decrypt: --scope reads raw captures only")
				end
				local filter = Util.clamp(tonumber(rest[2]) or 0.5, 0, 0.95)
				local threshold = Util.clamp(tonumber(rest[3]) or 0.5, 0, 1)
				scope(p, filter, threshold, env, io)
				io.out("short is a dot, long is a dash, a long gap ends a letter. answer: decrypt " .. arg .. " <word>", "dim")
				return
			end
			if flags.try then
				local candidate = table.concat(table.move(rest, 2, #rest, 1, {}), " ")
				local attempt = Ciphers.attemptFrom(p.kind, candidate)
				if not attempt or p.kind == "signal" or p.kind == "checksum" then
					return io.err("decrypt: --try needs a " .. p.kind .. " candidate. see 'help decrypt'")
				end
				io.out("preview (not submitted):", "dim")
				for _, l in ipairs(preview(p, attempt, width)) do
					io.out(l, "hi")
				end
				return
			end
			local answer = Util.trim(table.concat(table.move(rest, 2, #rest, 1, {}), " "))
			if answer == "" then
				io.out(p.title .. "   (" .. p.kind .. ", " .. p.dept .. ")", "hi")
				for _, l in ipairs(Util.wrap(p.brief, width)) do
					io.out(l, "dim")
				end
				io.out("")
				if solved then
					io.out("already decrypted. cat it, or read the case.", "dim")
					return
				end
				if p.kind == "signal" then
					io.out("tools: decrypt " .. arg .. " --scope <filter> <threshold>", "dim")
				elseif p.kind == "checksum" then
					H.printPuzzle(p.id, env, io)
					io.out("tools: decrypt " .. arg .. " --sums", "dim")
				else
					for _, l in ipairs(Util.wrap(cipherText(p), width)) do
						io.out(l, "hi")
					end
					io.out("")
					io.out("tools: --freq, --try <candidate>. answer: decrypt " .. arg .. " <answer>", "dim")
				end
				return
			end
			if solved then
				return io.out("cryptd: " .. p.file .. " is already decrypted. cat it.", "dim")
			end
			local attempt = Ciphers.attemptFrom(p.kind, answer)
			if not attempt then
				return io.err("decrypt: that is not a " .. p.kind .. " answer. see 'help decrypt'")
			end
			io.intent({ type = "puzzle/solve", id = p.id, attempt = attempt })
			if Ciphers.check(p, attempt) then
				io.out("cryptd: " .. p.file .. ": plaintext recovered.", "hi")
				for _, l in ipairs(Util.wrap(p.after, width)) do
					io.out(l)
				end
			else
				io.err("cryptd: " .. p.file .. ": does not decrypt. attempt logged.")
			end
		end,
	},
	{
		name = "sigan",
		usage = "sigan [register | fix | drift <register>]",
		summary = "signal analysis of precursor captures",
		detail = "With no argument, lists the captures on file and any caught live.\nregister         the capture's waveform, the 11.04 s lead and its bearing\nfix              plot every bearing together and find where they meet\ndrift <register> compare a capture's drift profile with known equipment (C4)",
		minClearance = 3,
		run = function(args, env, io)
			local s = env.s
			local caps = Signals.captures(s)
			local sub = string.lower(args[1] or "")
			if sub == "" then
				io.out(pad("REGISTER", 15) .. " " .. pad("STATION", 9) .. " " .. pad("RECORDED", 19) .. " NOTE", "dim")
				for _, c in ipairs(caps) do
					io.out(pad(c.register, 15) .. " " .. pad(Data.topo.nodes[c.station].id, 9) .. " " .. pad(Util.stamp(c.time), 19) .. " " .. c.note .. (c.doc and (" (" .. c.doc .. ")") or ""), c.live and "hi" or "normal")
				end
				io.out(#caps .. " captures. 'sigan <register>' for one, 'sigan fix' for all bearings.", "dim")
				return
			end
			if sub == "fix" then
				local fix = Signals.triangulate(caps)
				if not fix then
					return io.err("sigan: need bearings from two stations")
				end
				io.out("bearings:", "dim")
				for _, c in ipairs(caps) do
					io.out(string.format("  %-15s %-9s %6.1f deg", c.register, Data.topo.nodes[c.station].id, Signals.bearing(c)))
				end
				io.out("")
				io.out(string.format("least-squares fix  %.2f%s %.2f%s   spread %.0f km", math.abs(fix.lat), fix.lat >= 0 and "N" or "S", math.abs(fix.lon), fix.lon >= 0 and "E" or "W", fix.spreadKm), "hi")
				io.out(string.format("nearest site       %s, %.0f km", fix.nearest, fix.nearestKm), fix.nearest == "ORRERY-1" and "warn" or "normal")
				if fix.nearest == "ORRERY-1" then
					io.out("every precursor on file was transmitted from inside the building. rack 11 is T-11.", "warn")
					io.intent({ type = "flag", flag = "sigan:fix" })
				end
				return
			end
			if sub == "drift" then
				if s.clearance < 4 then
					io.err("sigan: drift matching: permission denied (requires " .. H.lvl(4) .. ")")
					io.intent({ type = "access/denied", target = "sigan:drift" })
					return
				end
				local c = args[2] and Signals.find(s, args[2])
				if not c then
					return io.err("usage: sigan drift <register>")
				end
				local prof = Signals.drift(c.register, 64)
				local m = Signals.driftMatch(prof, Signals.T11_PROFILE)
				local rows = Signals.plot(Util.map(prof, function(v)
					return Util.clamp(v / 200, -1, 1)
				end), math.min(64, env.cols - 6), 6)
				io.out("drift profile, " .. c.register .. " (Hz from 4.1 MHz)", "dim")
				for _, r in ipairs(rows) do
					io.out("  |" .. r)
				end
				io.out(string.format("match against T-11 line driver, serial 1983-0442: %.3f", m), m > 0.95 and "warn" or "hi")
				if m > 0.95 then
					io.out("the carrier was keyed by the line driver in this terminal.", "warn")
					io.intent({ type = "flag", flag = "sigan:t11" })
				else
					io.out("matches no equipment the Office owns.", "crit")
					io.intent({ type = "flag", flag = "sigan:foreign" })
				end
				return
			end
			local c = Signals.find(s, args[1])
			if not c then
				return io.err("sigan: " .. args[1] .. ": no such capture at your clearance")
			end
			local width = math.min(72, env.cols - 6)
			local wave = Signals.waveform(c, width * 4)
			local rows = Signals.plot(wave, width, 7)
			local st = Data.topo.nodes[c.station]
			io.out(c.register .. "   " .. st.id .. "   " .. Util.stamp(c.time) .. " Z", "hi")
			for _, r in ipairs(rows) do
				io.out("  |" .. r)
			end
			local span = Signals.PRECURSOR_LEAD + 4
			local axis = table.create(width, " ")
			axis[math.floor(2 / span * width) + 1] = "^"
			axis[math.min(width, math.floor((2 + Signals.PRECURSOR_LEAD) / span * width) + 1)] = "^"
			io.out("  |" .. table.concat(axis), "warn")
			io.out("   carrier on ........ 11.040 s ........ reference catches up", "dim")
			io.out(string.format("bearing from %s: %.1f deg", st.id, Signals.bearing(c)))
			io.out("note: " .. c.note .. (c.doc and ("   case " .. c.doc) or ""), "dim")
		end,
	},
}
