--!nocheck
-- The mechanics of every cipher on the decryption bench. Ciphertexts are derived from the
-- plaintexts in content, and answers are checked here, never on the client.

local Util = require(script.Parent.Util)

local Ciphers = {}

local A = 65

local function isLetter(c: string): boolean
	return #c == 1 and c >= "A" and c <= "Z"
end

local function mapLetters(text: string, fn): string
	local out = table.create(#text)
	for i = 1, #text do
		local c = string.sub(text, i, i)
		out[i] = isLetter(c) and fn(c) or c
	end
	return table.concat(out)
end

-- ---------------------------------------------------------------- substitution

function Ciphers.substitute(plain: string, alphabet: string): string
	return mapLetters(plain, function(c)
		local i = string.byte(c) - A + 1
		return string.sub(alphabet, i, i)
	end)
end

-- mapping: cipher letter -> plain letter; unmapped letters show as "_".
function Ciphers.applyMapping(cipher: string, mapping): string
	return mapLetters(cipher, function(c)
		return mapping[c] or "_"
	end)
end

function Ciphers.letterCounts(text: string)
	local out = {}
	for i = 1, #text do
		local c = string.sub(text, i, i)
		if isLetter(c) then
			out[c] = (out[c] or 0) + 1
		end
	end
	return out
end

function Ciphers.substitutionCipher(p): string
	return Ciphers.substitute(p.plain, p.alphabet)
end

-- ---------------------------------------------------------------- running key

function Ciphers.vigenere(text: string, key: string, decrypt: boolean?): string
	local k = string.gsub(string.upper(key), "[^A-Z]", "")
	if k == "" then
		return text
	end
	local i = 0
	return mapLetters(text, function(c)
		local shift = (string.byte(k, (i % #k) + 1) - A) * (decrypt and -1 or 1)
		i += 1
		return string.char(A + (string.byte(c) - A + shift) % 26)
	end)
end

-- ---------------------------------------------------------------- rotors

-- Fast rotor sets the starting shift, the middle adds its value per letter, the slow one once per 26 letters.
function Ciphers.rotor(text: string, rotors, decrypt: boolean?): string
	local f, m, s = rotors[1], rotors[2], rotors[3]
	local k = 0
	return mapLetters(text, function(c)
		local shift = f + m * k + s * (k // 26)
		k += 1
		return string.char(A + (string.byte(c) - A + (decrypt and -shift or shift)) % 26)
	end)
end

function Ciphers.rotorCipher(p): string
	return Ciphers.rotor(p.plain, p.rotors)
end

-- ---------------------------------------------------------------- signal

local MORSE = {
	A = ".-", B = "-...", C = "-.-.", D = "-..", E = ".", F = "..-.", G = "--.", H = "....", I = "..", J = ".---",
	K = "-.-", L = ".-..", M = "--", N = "-.", O = "---", P = ".--.", Q = "--.-", R = ".-.", S = "...", T = "-",
	U = "..-", V = "...-", W = ".--", X = "-..-", Y = "-.--", Z = "--..",
	["0"] = "-----", ["1"] = ".----", ["2"] = "..---", ["3"] = "...--", ["4"] = "....-", ["5"] = ".....",
	["6"] = "-....", ["7"] = "--...", ["8"] = "---..", ["9"] = "----.", ["."] = ".-.-.-", [","] = "--..--",
	[":"] = "---...", ["-"] = "-....-",
}
Ciphers.MORSE = MORSE
local FROM_MORSE = {}
for k, v in pairs(MORSE) do
	if string.match(k, "%a") then
		FROM_MORSE[v] = k
	end
end

-- Key-down/key-up runs in Morse units: dot 1, dash 3, gap 1 within a letter, 3 between letters.
function Ciphers.morseRuns(word: string)
	local runs = { { on = false, units = 4 } }
	word = string.upper(word)
	for li = 1, #word do
		local code = MORSE[string.sub(word, li, li)] or ""
		if li > 1 then
			table.insert(runs, { on = false, units = 3 })
		end
		for si = 1, #code do
			if si > 1 then
				table.insert(runs, { on = false, units = 1 })
			end
			table.insert(runs, { on = true, units = string.sub(code, si, si) == "." and 1 or 3 })
		end
	end
	table.insert(runs, { on = false, units = 4 })
	return runs
end

Ciphers.SIGNAL_RATE = 24

-- The raw trace: keying on a carrier, buried in noise. Deterministic per puzzle.
function Ciphers.signalSamples(p)
	local runs = Ciphers.morseRuns(p.answer)
	local out = {}
	local seed = 2166136261
	for i = 1, #p.id do
		seed = Util.imul(bit32.bxor(seed, string.byte(p.id, i)), 16777619)
	end
	local i = 0
	for _, r in ipairs(runs) do
		for _ = 1, r.units * Ciphers.SIGNAL_RATE do
			local hiss = (Util.noise1(seed, 1, i * 0.9) - 0.5) * 2 * p.noise + (Util.noise1(seed, 2, i * 0.13) - 0.5) * p.noise * 0.8
			i += 1
			out[i] = (r.on and 1 or 0) + hiss
		end
	end
	return out
end

-- One-pole low-pass, then a threshold: what the bench's filter and threshold controls do.
function Ciphers.demodulate(samples, smoothing: number, threshold: number)
	local out = table.create(#samples)
	local y = 0
	local a = Util.clamp(1 - smoothing, 0.01, 1)
	for i, x in ipairs(samples) do
		y += a * (x - y)
		out[i] = y > threshold
	end
	return out
end

-- Reads keyed runs back as letters; "?" where unreadable.
function Ciphers.readMorse(keyed): string
	local runs = {}
	for _, k in ipairs(keyed) do
		local last = runs[#runs]
		if last and last.on == k then
			last.n += 1
		else
			table.insert(runs, { on = k, n = 1 })
		end
	end
	local unit = Ciphers.SIGNAL_RATE
	local letter, out = "", ""
	local function flush()
		if letter == "" then
			return
		end
		out ..= FROM_MORSE[letter] or "?"
		letter = ""
	end
	for _, r in ipairs(runs) do
		if r.on then
			if r.n >= unit * 0.4 then
				letter ..= (r.n < unit * 2) and "." or "-"
			end
		elseif r.n >= unit * 2 then
			flush()
		end
	end
	flush()
	return out
end

-- ---------------------------------------------------------------- checksum

local function sum8(bytes): number
	local s = 0
	for _, b in ipairs(bytes) do
		s = (s + b) % 256
	end
	return s
end

-- The dump as stored: 16-byte blocks with checksums, one block damaged.
function Ciphers.checksumBlocks(p)
	local bytes = {}
	for i = 1, #p.plain do
		table.insert(bytes, string.byte(p.plain, i) % 256)
	end
	local blocks = {}
	for i = 1, #bytes, 16 do
		local b = {}
		for j = i, math.min(i + 15, #bytes) do
			table.insert(b, bytes[j])
		end
		while #b < 16 do
			table.insert(b, 0)
		end
		table.insert(blocks, { bytes = b, sum = sum8(b) })
	end
	local bad = blocks[p.bad + 1]
	if bad then
		local broken = {}
		for i, x in ipairs(bad.bytes) do
			broken[i] = ((i - 1) % 5 == 2) and bit32.bxor(x, 0x5a) or x
		end
		blocks[p.bad + 1] = { bytes = broken, sum = bad.sum }
	end
	return blocks
end

function Ciphers.blockOk(b): boolean
	return sum8(b.bytes) == b.sum
end

-- ---------------------------------------------------------------- checking

function Ciphers.check(p, a): boolean
	if p.kind ~= a.kind then
		return false
	end
	if p.kind == "substitution" then
		return Ciphers.applyMapping(Ciphers.substitutionCipher(p), a.mapping) == p.plain
	elseif p.kind == "vigenere" then
		return Ciphers.vigenere(Ciphers.vigenere(p.plain, p.key), a.key, true) == p.plain
	elseif p.kind == "rotor" then
		return Ciphers.rotor(Ciphers.rotorCipher(p), a.rotors, true) == p.plain
	elseif p.kind == "signal" then
		return string.upper(Util.trim(a.word)) == p.answer
	elseif p.kind == "checksum" then
		return a.block == p.bad
	end
	return false
end

-- Reads a typed answer as an attempt for a puzzle kind; nil when it cannot be one.
function Ciphers.attemptFrom(kind: string, answer: string)
	local a = string.upper(Util.trim(answer))
	if kind == "substitution" then
		local alpha = string.gsub(a, "%s+", "")
		if #alpha ~= 26 or string.find(alpha, "[^A-Z?]") then
			return nil
		end
		local mapping = {}
		for i = 1, 26 do
			local c = string.sub(alpha, i, i)
			if c ~= "?" then
				mapping[c] = string.char(64 + i)
			end
		end
		return { kind = kind, mapping = mapping }
	elseif kind == "vigenere" or kind == "signal" then
		if a == "" or string.find(a, "[^A-Z]") then
			return nil
		end
		return kind == "vigenere" and { kind = kind, key = a } or { kind = kind, word = a }
	elseif kind == "rotor" then
		local n = {}
		for w in string.gmatch(a, "[^%s,]+") do
			table.insert(n, tonumber(w))
		end
		if #n ~= 3 then
			return nil
		end
		for _, x in ipairs(n) do
			if not x or x ~= math.floor(x) or x < 0 or x > 25 then
				return nil
			end
		end
		return { kind = kind, rotors = n }
	elseif kind == "checksum" then
		local b = tonumber(a)
		if not b or b ~= math.floor(b) or b < 0 then
			return nil
		end
		return { kind = kind, block = b }
	end
	return nil
end

-- ---------------------------------------------------------------- intercept encodings

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

function Ciphers.base64(text: string): string
	local out = {}
	for i = 1, #text, 3 do
		local a, b, c = string.byte(text, i, i + 2)
		local n = a * 65536 + (b or 0) * 256 + (c or 0)
		local q = {
			string.sub(B64, n // 262144 + 1, n // 262144 + 1),
			string.sub(B64, (n // 4096) % 64 + 1, (n // 4096) % 64 + 1),
			b and string.sub(B64, (n // 64) % 64 + 1, (n // 64) % 64 + 1) or "=",
			c and string.sub(B64, n % 64 + 1, n % 64 + 1) or "=",
		}
		table.insert(out, table.concat(q))
	end
	return table.concat(out)
end

function Ciphers.rot13(text: string): string
	return (string.gsub(text, "%a", function(c)
		local base = c >= "a" and 97 or 65
		return string.char(base + (string.byte(c) - base + 13) % 26)
	end))
end

function Ciphers.encode(text: string, enc: string): string
	if enc == "rot13" then
		return Ciphers.rot13(text)
	elseif enc == "base64" then
		return Ciphers.base64(text)
	elseif enc == "morse" then
		local words = {}
		for w in string.gmatch(string.upper(text), "%S+") do
			local codes = {}
			for i = 1, #w do
				local code = MORSE[string.sub(w, i, i)]
				if code then
					table.insert(codes, code)
				end
			end
			if #codes > 0 then
				table.insert(words, table.concat(codes, " "))
			end
		end
		return table.concat(words, " / ")
	end
	return text
end

return Ciphers
