--!nocheck
-- Helpers shared by the command modules.

local Orrery = script.Parent.Parent
local Util = require(Orrery.Util)
local Data = require(Orrery.Data)
local Vfs = require(Orrery.Vfs)
local Archive = require(Orrery.Archive)
local Ciphers = require(Orrery.Ciphers)
local Engine = require(Orrery.Engine)

local H = {
	Util = Util,
	Data = Data,
	Vfs = Vfs,
	Archive = Archive,
	Ciphers = Ciphers,
	Engine = Engine,
	World = Engine.World,
	Net = Engine.Net,
	Procs = Engine.Procs,
}

H.lvl = Data.lvl

function H.utc(ms: number): string
	return Util.stamp(ms)
end

function H.fsContext(env)
	local s = env.s
	return {
		operator = s.operator,
		home = env.vfs.home,
		session = s.session,
		firstContact = s.firstContact,
		time = s.time,
		clearance = s.clearance,
		flags = s.flags,
	}
end

-- Deterministic damage: the same file always breaks the same way.
function H.corrupt(text: string, seed: string): string
	local glyphs = { "░", "▒", "▓", "█", "·", "¤", "#", "%", "@", "?" }
	local h = Util.fnv1a(seed)
	local out = {}
	local i = 0
	for _, cp in utf8.codes(text) do
		local c = utf8.char(cp)
		local r = (Util.imul(bit32.bxor(h, i), 0x9e3779b1) % 1000) / 1000
		if c ~= "\n" and r < 0.07 then
			table.insert(out, glyphs[(i + h) % #glyphs + 1])
		else
			table.insert(out, c)
		end
		i += 1
	end
	return table.concat(out)
end

function H.denied(io, cmd: string, target: string, need: number, flagTarget: string)
	io.err(cmd .. ": " .. target .. ": permission denied (requires " .. H.lvl(need) .. ")")
	io.out("attempt recorded by axiomd", "dim")
	io.intent({ type = "access/denied", target = flagTarget })
end

function H.wrapWidth(env): number
	return math.min(76, (env.cols or 80) - 2)
end

-- Prints an archive case and records the reading.
function H.printDocument(id: string, env, io): boolean
	local s = env.s
	local doc = Archive.get(id, s)
	if not doc then
		io.err("archive: no case " .. string.upper(id))
		return false
	end
	local level = Archive.readLevel(doc, s.clearance, s.flagSet)
	local body = Archive.render(doc, level, s.flagSet)
	local banner = H.lvl(doc.clearance) .. " // " .. doc.dept .. " // " .. doc.caveat
	io.out(banner, "hi")
	io.out(doc.id .. "   " .. string.upper(doc.title), "hi")
	io.out("filed " .. doc.date .. "   type " .. doc.type .. "   refs " .. (#doc.refs > 0 and table.concat(doc.refs, " ") or "none"), "dim")
	io.out("")
	if not body then
		H.denied(io, "archive", doc.id, doc.clearance, doc.id)
		return false
	end
	for _, para in ipairs(body) do
		io.out(para)
		io.out("")
	end
	io.out(banner, "hi")
	io.intent({ type = "flag", flag = "doc:" .. doc.id })
	return true
end

-- Enciphered files print as stored, or as plaintext once solved.
function H.printPuzzle(id: string, env, io)
	local s = env.s
	local p = Data.puzzleById(id)
	if not p then
		return
	end
	local solved = s.flagSet["solved:" .. p.id]
	local w = H.wrapWidth(env)
	if solved and p.kind ~= "signal" then
		io.out("-- decrypted copy (" .. p.kind .. ") --", "dim")
		for _, l in ipairs(Util.wrap(p.plain, w)) do
			io.out(l)
		end
		return
	end
	if p.kind == "substitution" then
		for _, l in ipairs(Util.wrap(Ciphers.substitutionCipher(p), w)) do
			io.out(l, "hi")
		end
	elseif p.kind == "rotor" then
		for _, l in ipairs(Util.wrap(Ciphers.rotorCipher(p), w)) do
			io.out(l, "hi")
		end
	elseif p.kind == "vigenere" then
		for _, l in ipairs(Util.wrap(Ciphers.vigenere(p.plain, p.key), w)) do
			io.out(l, "hi")
		end
	elseif p.kind == "signal" then
		io.out(solved and ("capture decoded: " .. p.answer) or "raw capture: 1 channel, unsigned samples. not printable. try: decrypt " .. p.file .. " --scope", "dim")
	elseif p.kind == "checksum" then
		for i, b in ipairs(Ciphers.checksumBlocks(p)) do
			local hex = Util.map(b.bytes, function(x)
				return string.format("%02x", x)
			end)
			io.out(string.format("%04x  %s  | %02x", (i - 1) * 16, table.concat(hex, " "), b.sum), "dim")
		end
		io.out("16-byte blocks, checksum after the bar. the dump does not load.", "warn")
	end
	io.out("decrypt " .. p.file, "dim")
end

function H.resolveDir(env, path: string)
	local s = env.s
	local abs = Vfs.normalize(path, env.cwd, env.vfs.home)
	local r = env.vfs:lookup(abs, s.clearance, s.flagSet)
	if not r.ok then
		if r.error == "denied" then
			return { ok = false, msg = "permission denied", need = r.need or 1, path = r.path }
		end
		return { ok = false, msg = r.error == "notdir" and "not a directory" or "no such file or directory", path = abs }
	end
	if r.node.kind ~= "dir" then
		return { ok = false, msg = "not a directory", path = abs }
	end
	if (r.node.clearance or 1) > s.clearance then
		return { ok = false, msg = "permission denied", need = r.node.clearance or 1, path = abs }
	end
	return { ok = true, dir = r.node, path = abs }
end

function H.bar(v: number, w: number): string
	local n = Util.clamp(math.floor(v * w + 0.5), 0, w)
	return "[" .. string.rep("#", n) .. string.rep(".", w - n) .. "]"
end

function H.unreadCount(s): number
	local n = 0
	for _, m in ipairs(s.world.mail) do
		if m.direct and m.kind ~= "sent" and not s.world.read[m.id] then
			n += 1
		end
	end
	return n
end

return H
