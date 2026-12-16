--!nocheck
-- Small helpers the rest of the port leans on: string padding and splitting, 32-bit hashing
-- that matches the web build (FNV-1a, mulberry32), value noise, and UTC formatting.

local Util = {}

local TWO32 = 4294967296

-- Math.imul for unsigned 32-bit operands, exact in doubles.
function Util.imul(a: number, b: number): number
	a = a % TWO32
	b = b % TWO32
	local ah, al = a // 65536, a % 65536
	local bh, bl = b // 65536, b % 65536
	return (al * bl + ((ah * bl + al * bh) % 65536) * 65536) % TWO32
end
local imul = Util.imul

function Util.u32(n: number): number
	return n % TWO32
end

function Util.fnv1a(input: string): number
	local h = 0x811c9dc5
	for i = 1, #input do
		h = bit32.bxor(h, string.byte(input, i))
		h = imul(h, 0x01000193)
	end
	return h
end

-- Deterministic generator (mulberry32), state is one uint32.
local Rng = {}
Rng.__index = Rng

function Util.Rng(state: number)
	return setmetatable({ state = state % TWO32 }, Rng)
end

function Rng:next(): number
	local nxt = (self.state + 0x6d2b79f5) % TWO32
	self.state = nxt
	local t = nxt
	t = imul(bit32.bxor(t, bit32.rshift(t, 15)), bit32.bor(t, 1))
	t = bit32.bxor(t, (t + imul(bit32.bxor(t, bit32.rshift(t, 7)), bit32.bor(t, 61))) % TWO32)
	return bit32.bxor(t, bit32.rshift(t, 14)) / TWO32
end

function Rng:int(lo: number, hi: number): number
	return lo + math.floor(self:next() * (hi - lo + 1))
end

function Rng:chance(p: number): boolean
	return self:next() < p
end

function Rng:pick(items)
	assert(#items > 0, "Rng:pick on empty list")
	return items[math.floor(self:next() * #items) + 1]
end

-- Stateless hash to [0,1). Not bit-identical to the web build's integer hash (exact 32-bit
-- multiplies are slow in Luau), but just as smooth and just as deterministic.
local function hash01(seed: number, channel: number, i: number): number
	local x = math.sin((seed % 65521) * 0.0137 + channel * 78.233 + i * 12.9898) * 43758.5453
	return x - math.floor(x)
end

function Util.noise1(seed: number, channel: number, t: number): number
	local i = math.floor(t)
	local f = t - i
	local a = hash01(seed, channel, i)
	local b = hash01(seed, channel, i + 1)
	local u = f * f * (3 - 2 * f)
	return a + (b - a) * u
end

function Util.fractal(seed: number, channel: number, t: number): number
	local n = Util.noise1
	return n(seed, channel, t) * 0.6 + n(seed, channel + 101, t * 3.1) * 0.28 + n(seed, channel + 202, t * 9.7) * 0.12
end

function Util.clamp(v: number, lo: number, hi: number): number
	if v < lo then
		return lo
	elseif v > hi then
		return hi
	end
	return v
end

-- ---------------------------------------------------------------- strings

-- Character length counting UTF-8 code points, so padding lines up with block glyphs.
function Util.len(s: string): number
	return utf8.len(s) or #s
end

function Util.padEnd(s: string, w: number, ch: string?): string
	local n = Util.len(s)
	if n >= w then
		return s
	end
	return s .. string.rep(ch or " ", w - n)
end

function Util.padStart(s: string, w: number, ch: string?): string
	local n = Util.len(s)
	if n >= w then
		return s
	end
	return string.rep(ch or " ", w - n) .. s
end

-- Player text made safe to show and to store: valid UTF-8 only (DataStores refuse anything
-- else), control characters turned into spaces, cut on a character boundary at maxBytes.
function Util.cleanText(s: string, maxBytes: number): string
	local out = {}
	local used = 0
	local i = 1
	local n = #s
	while i <= n do
		local c = string.byte(s, i)
		local len = if c < 0x80 then 1 elseif c >= 0xC2 and c < 0xE0 then 2 elseif c >= 0xE0 and c < 0xF0 then 3 elseif c >= 0xF0 and c < 0xF5 then 4 else 0
		local piece = " "
		local step = 1
		if len == 1 then
			piece = (c < 32 or c == 127) and " " or string.char(c)
		elseif len > 1 and i + len - 1 <= n then
			local ok, cp = pcall(utf8.codepoint, s, i)
			local bytes = string.sub(s, i, i + len - 1)
			if ok and cp and not (cp >= 0xD800 and cp <= 0xDFFF) and cp <= 0x10FFFF and utf8.char(cp) == bytes then
				piece = (cp >= 0x80 and cp < 0xA0) and " " or bytes
				step = len
			else
				piece = "?"
			end
		else
			piece = "?"
		end
		if used + #piece > maxBytes then
			break
		end
		table.insert(out, piece)
		used += #piece
		i += step
	end
	return table.concat(out)
end

-- First w code points of s.
function Util.sub(s: string, i: number, j: number?): string
	local n = Util.len(s)
	j = j or n
	if i < 1 then
		i = 1
	end
	if j > n then
		j = n
	end
	if i > j then
		return ""
	end
	local a = utf8.offset(s, i)
	local b = utf8.offset(s, j + 1)
	if not a then
		return ""
	end
	return string.sub(s, a, (b or (#s + 1)) - 1)
end

function Util.startsWith(s: string, prefix: string): boolean
	return string.sub(s, 1, #prefix) == prefix
end

function Util.endsWith(s: string, suffix: string): boolean
	return suffix == "" or string.sub(s, -#suffix) == suffix
end

function Util.trim(s: string): string
	return (string.gsub(s, "^%s*(.-)%s*$", "%1"))
end

-- Splits on a literal separator; keeps empty fields.
function Util.split(s: string, sep: string): { string }
	local out = {}
	local start = 1
	while true do
		local a, b = string.find(s, sep, start, true)
		if not a then
			table.insert(out, string.sub(s, start))
			break
		end
		table.insert(out, string.sub(s, start, a - 1))
		start = b + 1
	end
	return out
end

function Util.words(s: string): { string }
	local out = {}
	for w in string.gmatch(s, "%S+") do
		table.insert(out, w)
	end
	return out
end

function Util.replaceAll(s: string, find: string, repl: string): string
	local out = {}
	local start = 1
	while true do
		local a, b = string.find(s, find, start, true)
		if not a then
			table.insert(out, string.sub(s, start))
			break
		end
		table.insert(out, string.sub(s, start, a - 1))
		table.insert(out, repl)
		start = b + 1
	end
	return table.concat(out)
end

function Util.includes(list, value): boolean
	return table.find(list, value) ~= nil
end

function Util.fixed(n: number, digits: number): string
	return string.format("%." .. digits .. "f", n)
end

-- Word wrap at a width; never splits words.
function Util.wrap(text: string, width: number): { string }
	local out = {}
	local line = ""
	for _, w in ipairs(Util.split(text, " ")) do
		if line ~= "" and Util.len(line) + 1 + Util.len(w) > width then
			table.insert(out, line)
			line = w
		elseif line ~= "" then
			line = line .. " " .. w
		else
			line = w
		end
	end
	if line ~= "" then
		table.insert(out, line)
	end
	return out
end

function Util.map(list, fn)
	local out = table.create(#list)
	for i, v in ipairs(list) do
		out[i] = fn(v, i)
	end
	return out
end

function Util.filter(list, fn)
	local out = {}
	for i, v in ipairs(list) do
		if fn(v, i) then
			table.insert(out, v)
		end
	end
	return out
end

function Util.find(list, fn)
	for i, v in ipairs(list) do
		if fn(v, i) then
			return v, i
		end
	end
	return nil, nil
end

function Util.some(list, fn): boolean
	for i, v in ipairs(list) do
		if fn(v, i) then
			return true
		end
	end
	return false
end

-- ---------------------------------------------------------------- time

-- Milliseconds since the Unix epoch, from DateTime in Roblox or os.time elsewhere.
function Util.nowMs(): number
	if DateTime ~= nil then
		return DateTime.now().UnixTimestampMillis
	end
	return os.time() * 1000
end

local function pad2(n: number): string
	return string.format("%02d", n)
end
Util.pad2 = pad2

-- Days-from-civil and back, so formatting never depends on the host's time zone.
local function civil(days: number)
	local z = days + 719468
	local era = (z >= 0 and z or z - 146096) // 146097
	local doe = z - era * 146097
	local yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
	local y = yoe + era * 400
	local doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
	local mp = (5 * doy + 2) // 153
	local d = doy - (153 * mp + 2) // 5 + 1
	local m = mp < 10 and mp + 3 or mp - 9
	if m <= 2 then
		y += 1
	end
	return y, m, d
end

function Util.daysFromCivil(y: number, m: number, d: number): number
	if m <= 2 then
		y -= 1
	end
	local era = (y >= 0 and y or y - 399) // 400
	local yoe = y - era * 400
	local mp = m > 2 and m - 3 or m + 9
	local doy = (153 * mp + 2) // 5 + d - 1
	local doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
	return era * 146097 + doe - 719468
end

-- Date.UTC equivalent; month is 1-based here.
function Util.utcMs(y: number, mo: number, d: number, h: number?, mi: number?, s: number?): number
	return ((Util.daysFromCivil(y, mo, d) * 24 + (h or 0)) * 60 + (mi or 0)) * 60000 + (s or 0) * 1000
end

function Util.parts(ms: number)
	local secs = math.floor(ms / 1000)
	local days = secs // 86400
	local rem = secs - days * 86400
	local y, m, d = civil(days)
	return y, m, d, rem // 3600, (rem % 3600) // 60, rem % 60
end

-- "YYYY-MM-DD HH:MM:SS"
function Util.stamp(ms: number): string
	local y, m, d, h, mi, s = Util.parts(ms)
	return string.format("%04d-%s-%s %s:%s:%s", y, pad2(m), pad2(d), pad2(h), pad2(mi), pad2(s))
end

function Util.isoDate(ms: number): string
	return string.sub(Util.stamp(ms), 1, 10)
end

function Util.hms(ms: number): string
	return string.sub(Util.stamp(ms), 12, 19)
end

function Util.hm(ms: number): string
	return string.sub(Util.stamp(ms), 12, 16)
end

function Util.year(ms: number): number
	local y = Util.parts(ms)
	return y
end

-- "Nh MMm SSs"
function Util.elapsed(ms: number): string
	local s = math.floor(ms / 1000)
	return string.format("%dh %sm %ss", s // 3600, pad2((s % 3600) // 60), pad2(s % 60))
end

-- Parses "YYYY-MM-DDTHH:MM:SSZ".
function Util.parseIso(text: string): number
	local y, mo, d, h, mi, s = string.match(text, "^(%d+)-(%d+)-(%d+)T(%d+):(%d+):(%d+)")
	return Util.utcMs(tonumber(y), tonumber(mo), tonumber(d), tonumber(h), tonumber(mi), tonumber(s))
end

return Util
