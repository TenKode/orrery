--!nocheck
-- Signal analysis: precursor captures, their bearings, the least-squares fix where the
-- bearings meet, and drift profiles. Pure and deterministic.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)

local Signals = {}

local topo = Data.topo
local RAD = math.pi / 180
Signals.PRECURSOR_LEAD = 11.04

local ARCHIVE = {
	{ register = "PRC-1983-0001", station = "SIGHT-KV", date = "1983-10-14T02:51:00Z", clearance = 1, note = "first recording", doc = "INC-1983-0001" },
	{ register = "PRC-1986-0007", station = "SIGHT-KV", date = "1986-02-11T02:51:06Z", clearance = 2, note = "oldest open lacuna", doc = "LED-1986-0007" },
	{ register = "PRC-1990-0102", station = "SIGHT-TR", date = "1990-01-02T11:04:00Z", clearance = 3, note = "plain-language keying", doc = "INT-1990-0102" },
	{ register = "PRC-1997-0012", station = "SIGHT-HL", date = "1997-04-12T04:12:00Z", clearance = 2, note = "station log dated 2031", doc = "INC-1997-0012" },
	{ register = "PRC-2004-0031", station = "SIGHT-MB", date = "2004-07-19T19:40:11Z", clearance = 2, note = "routine" },
	{ register = "PRC-2009-1114", station = "SIGHT-KV", date = "2009-11-14T03:00:00Z", clearance = 4, note = "TALLOW test transmission", doc = "RES-2009-0007" },
	{ register = "PRC-2015-0228", station = "SIGHT-AN", date = "2015-02-28T08:15:42Z", clearance = 2, note = "routine" },
	{ register = "PRC-2022-0019", station = "SIGHT-CW", date = "2022-10-14T02:51:00Z", clearance = 2, note = "anniversary of first recording" },
}

-- Archived and live captures visible at a clearance, oldest first.
function Signals.captures(s)
	local out = {}
	for _, a in ipairs(ARCHIVE) do
		local st = Data.nodeIndex(a.station)
		if st and a.clearance <= s.clearance then
			table.insert(out, { register = a.register, station = st, time = Util.parseIso(a.date), note = a.note, doc = a.doc, live = false })
		end
	end
	for _, c in ipairs(s.net.captures) do
		table.insert(out, { register = c.register, station = c.station, time = c.time, note = "live capture", live = true })
	end
	return out
end

function Signals.find(s, register: string)
	local key = string.upper(register)
	for _, c in ipairs(Signals.captures(s)) do
		if c.register == key then
			return c
		end
	end
	return nil
end

-- ---------------------------------------------------------------- geometry

local function vec(lat, lon)
	return { math.cos(lat * RAD) * math.cos(lon * RAD), math.cos(lat * RAD) * math.sin(lon * RAD), math.sin(lat * RAD) }
end
local function dot(a, b)
	return a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
end
local function cross(a, b)
	return { a[2] * b[3] - a[3] * b[2], a[3] * b[1] - a[1] * b[3], a[1] * b[2] - a[2] * b[1] }
end
local function norm(a)
	local l = math.sqrt(a[1] ^ 2 + a[2] ^ 2 + a[3] ^ 2)
	if l == 0 then
		l = 1
	end
	return { a[1] / l, a[2] / l, a[3] / l }
end

function Signals.greatCircleKm(lat1, lon1, lat2, lon2)
	local dLat = (lat2 - lat1) * RAD
	local dLon = (lon2 - lon1) * RAD
	local a = math.sin(dLat / 2) ^ 2 + math.cos(lat1 * RAD) * math.cos(lat2 * RAD) * math.sin(dLon / 2) ^ 2
	return 2 * 6371 * math.asin(math.min(1, math.sqrt(a)))
end

function Signals.initialBearing(lat1, lon1, lat2, lon2)
	local y = math.sin((lon2 - lon1) * RAD) * math.cos(lat2 * RAD)
	local x = math.cos(lat1 * RAD) * math.sin(lat2 * RAD) - math.sin(lat1 * RAD) * math.cos(lat2 * RAD) * math.cos((lon2 - lon1) * RAD)
	return ((math.atan2(y, x) / RAD) % 360 + 360) % 360
end

function Signals.destination(lat, lon, bearing, km)
	local d = km / 6371
	local b = bearing * RAD
	local la = math.asin(math.sin(lat * RAD) * math.cos(d) + math.cos(lat * RAD) * math.sin(d) * math.cos(b))
	local lo = lon * RAD + math.atan2(math.sin(b) * math.sin(d) * math.cos(lat * RAD), math.cos(d) - math.sin(lat * RAD) * math.sin(la))
	return la / RAD, ((lo / RAD + 540) % 360 + 360) % 360 - 180
end

-- The bearing the station's direction finder recorded: always towards ORRERY-1, within a few tenths of a degree.
function Signals.bearing(c)
	local st = topo.nodes[c.station]
	local core = topo.nodes[topo.core]
	local err = ((Util.fnv1a("bearing:" .. c.register) % 1000) / 1000 - 0.5) * 0.8
	return (Signals.initialBearing(st.lat, st.lon, core.lat, core.lon) + err + 360) % 360
end

-- Least-squares intersection of the bearing lines. Needs two stations that are not co-located.
function Signals.triangulate(captures)
	local lines = {}
	local stations, nStations = {}, 0
	for _, c in ipairs(captures) do
		local st = topo.nodes[c.station]
		local p = vec(st.lat, st.lon)
		local alat, alon = Signals.destination(st.lat, st.lon, Signals.bearing(c), 100)
		local d = vec(alat, alon)
		table.insert(lines, { n = norm(cross(p, d)), d = norm({ d[1] - p[1], d[2] - p[2], d[3] - p[3] }) })
		if not stations[c.station] then
			stations[c.station] = true
			nStations += 1
		end
	end
	if #lines < 2 or nStations < 2 then
		return nil
	end
	local m = table.create(9, 0)
	for _, l in ipairs(lines) do
		for i = 1, 3 do
			for j = 1, 3 do
				m[(i - 1) * 3 + j] += l.n[i] * l.n[j]
			end
		end
	end
	local k = #lines + 1
	local x = norm({ 1, 0.3, 0.7 })
	for _ = 1, 200 do
		x = norm({
			k * x[1] - (m[1] * x[1] + m[2] * x[2] + m[3] * x[3]),
			k * x[2] - (m[4] * x[1] + m[5] * x[2] + m[6] * x[3]),
			k * x[3] - (m[7] * x[1] + m[8] * x[2] + m[9] * x[3]),
		})
	end
	local ahead = 0
	for _, l in ipairs(lines) do
		ahead += dot(l.d, x)
	end
	if ahead < 0 then
		x = { -x[1], -x[2], -x[3] }
	end
	local lat = math.asin(Util.clamp(x[3], -1, 1)) / RAD
	local lon = math.atan2(x[2], x[1]) / RAD
	local sq = 0
	for _, l in ipairs(lines) do
		sq += math.asin(math.min(1, math.abs(dot(l.n, x)))) ^ 2
	end
	local spread = math.sqrt(sq / #lines) * 6371
	local nearest, nearestKm = "", math.huge
	for _, n in ipairs(topo.nodes) do
		if n.kind ~= "relay" then
			local km = Signals.greatCircleKm(lat, lon, n.lat, n.lon)
			if km < nearestKm then
				nearest, nearestKm = n.id, km
			end
		end
	end
	return { lat = lat, lon = lon, spreadKm = spread, nearest = nearest, nearestKm = nearestKm }
end

-- ---------------------------------------------------------------- waveforms

-- Carrier envelope sampled n times, 2 s before the carrier to 2 s after the reference caught up.
function Signals.waveform(c, n: number)
	local out = {}
	local h = Util.fnv1a(c.register)
	local st = h == 0 and 1 or h
	local function rnd()
		st = (Util.imul(bit32.bxor(st, bit32.rshift(st, 15)), 0x2c1b3c6d) + 0x9e3779b9) % 4294967296
		return (st % 10000) / 10000
	end
	local lead = Signals.PRECURSOR_LEAD
	local span = lead + 4
	for i = 0, n - 1 do
		local t = (i / n) * span - 2
		local on = t >= 0 and t <= lead
		local env = on and math.min(1, t * 4, (lead - t) * 4) or 0
		local carrier = math.sin(t * 40 + (h % 7)) * 0.6 + math.sin(t * 97 + (h % 13)) * 0.2
		out[i + 1] = Util.clamp(env * carrier + (rnd() - 0.5) * (on and 0.25 or 0.12), -1, 1)
	end
	return out
end

-- Drift profile: offset from 4.1 MHz over the capture, the signature of the equipment.
function Signals.drift(register: string, n: number)
	local out = {}
	local foreign = register == "PRC-1997-0012"
	local j = Util.fnv1a("jitter:" .. register)
	for i = 0, n - 1 do
		local u = i / math.max(1, n - 1)
		local base
		if foreign then
			base = 140 * math.sin(u * math.pi * 3.2) - 60 * u
		else
			base = 180 * (1 - math.exp(-u * 6)) - 70 * u + 12 * math.sin(u * 44)
		end
		out[i + 1] = base + ((bit32.band(bit32.rshift(j, i % 24), 7)) - 3.5) * 2
	end
	return out
end

function Signals.driftMatch(a, b): number
	local n = math.min(#a, #b)
	local ma, mb = 0, 0
	for i = 1, n do
		ma += a[i]
		mb += b[i]
	end
	ma /= n
	mb /= n
	local sab, saa, sbb = 0, 0, 0
	for i = 1, n do
		local x, y = a[i] - ma, b[i] - mb
		sab += x * y
		saa += x * x
		sbb += y * y
	end
	if saa == 0 or sbb == 0 then
		return 0
	end
	return sab / math.sqrt(saa * sbb)
end

Signals.T11_PROFILE = Signals.drift("T-11", 64)

-- A trace as rows of text: '#' where the signal is, rows from +1 down to -1.
function Signals.plot(samples, width: number, height: number, markers)
	local cols = {}
	for x = 1, width do
		local a = math.floor((x - 1) / width * #samples) + 1
		local b = math.max(a, math.floor(x / width * #samples))
		local lo, hi = math.huge, -math.huge
		for i = a, b do
			local v = samples[i]
			if v then
				lo = math.min(lo, v)
				hi = math.max(hi, v)
			end
		end
		cols[x] = { lo = lo, hi = hi }
	end
	local rows = {}
	for r = 1, height do
		local top = 1 - (r - 1) / height * 2
		local bottom = 1 - r / height * 2
		local line = table.create(width, " ")
		for x = 1, width do
			local c = cols[x]
			if c.hi >= bottom and c.lo <= top then
				line[x] = "#"
			elseif markers and markers[x] then
				line[x] = markers[x]
			end
		end
		rows[r] = table.concat(line)
	end
	return rows
end

return Signals
