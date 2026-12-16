--!nocheck
-- The terminal shell: tokenises a line, finds the command, enforces clearance and lockdown,
-- and runs it. Commands only read state; what they change comes back as intents, applied
-- by the engine after the command has printed.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)
local Engine = require(script.Parent.Engine)
local Vfs = require(script.Parent.Vfs)
local Net = require(script.Parent.Net)

local Shell = {}

local MAX_LINE = 512
local LOCKDOWN_ALLOWED = { override = true, status = true, help = true, clear = true, who = true, date = true, man = true, history = true, whoami = true, klog = true }

-- Words, single or double quotes, backslash escapes.
function Shell.tokenize(line: string)
	local argv = {}
	local cur = {}
	local inWord = false
	local quote = nil
	local i = 1
	while i <= #line do
		local c = string.sub(line, i, i)
		if quote then
			if c == quote then
				quote = nil
			elseif c == "\\" and quote == '"' and i < #line then
				i += 1
				table.insert(cur, string.sub(line, i, i))
			else
				table.insert(cur, c)
			end
		elseif c == '"' or c == "'" then
			quote = c
			inWord = true
		elseif c == "\\" and i < #line then
			i += 1
			table.insert(cur, string.sub(line, i, i))
			inWord = true
		elseif string.match(c, "%s") then
			if inWord then
				table.insert(argv, table.concat(cur))
			end
			cur = {}
			inWord = false
		else
			table.insert(cur, c)
			inWord = true
		end
		i += 1
	end
	if quote then
		return { argv = {}, error = "unterminated " .. (quote == '"' and "double" or "single") .. " quote" }
	end
	if inWord then
		table.insert(argv, table.concat(cur))
	end
	return { argv = argv }
end

-- Flags (-a, --purge, -al expands to -a -l) and positional arguments.
function Shell.splitFlags(args)
	local flags, rest = {}, {}
	local literal = false
	for _, a in ipairs(args) do
		if literal or string.sub(a, 1, 1) ~= "-" or a == "-" then
			table.insert(rest, a)
		elseif a == "--" then
			literal = true
		elseif string.sub(a, 1, 2) == "--" then
			flags[string.sub(a, 3)] = true
		else
			for k = 2, #a do
				flags[string.sub(a, k, k)] = true
			end
		end
	end
	return flags, rest
end

-- ---------------------------------------------------------------- command table

local COMMANDS = {}
Shell.COMMANDS = COMMANDS
local BY_NAME = {}

local function register(list)
	for _, c in ipairs(list) do
		table.insert(COMMANDS, c)
		BY_NAME[c.name] = c
	end
end

local Commands = script.Parent.Commands
local H = require(Commands.Common)
H.Shell = Shell
register(require(Commands.Base))
register(require(Commands.NetCmds))
register(require(Commands.WorldCmds))
register(require(Commands.Bench))
register(require(Commands.Story))

function Shell.find(name: string)
	return BY_NAME[string.lower(name)]
end

function Shell.commandNames()
	return Util.map(COMMANDS, function(c)
		return c.name
	end)
end

-- ---------------------------------------------------------------- execute

-- env: { s, cwd, history, vfs, cols }. Returns { lines, cwd, effects }; intents are applied to s.
function Shell.execute(input: string, env)
	local lines, intents, effects = {}, {}, {}
	local cwd = env.cwd
	local s = env.s
	local io = {
		out = function(text, tone)
			table.insert(lines, { text = text or "", tone = tone or "normal" })
		end,
		err = function(text)
			table.insert(lines, { text = text, tone = "warn" })
		end,
		intent = function(i)
			table.insert(intents, i)
		end,
		effect = function(e)
			table.insert(effects, e)
		end,
		cd = function(p)
			cwd = p
		end,
	}
	local line = string.sub(input, 1, MAX_LINE)
	local parsed = Shell.tokenize(line)
	local function finish()
		for _, i in ipairs(intents) do
			Engine.dispatch(s, i)
		end
		return { lines = lines, cwd = cwd, effects = effects }
	end
	if parsed.error then
		io.err("orrery: " .. parsed.error)
		return finish()
	end
	local name = parsed.argv[1]
	if not name then
		return finish()
	end
	local args = table.move(parsed.argv, 2, #parsed.argv, 1, {})
	local cmd = BY_NAME[string.lower(name)]
	if Engine.World.hasActive(s, "lockdown") and cmd and not LOCKDOWN_ALLOWED[cmd.name] then
		io.err("axiomd: T-11 restricted during lockdown")
		io.out("enter 'override <code>' or wait for AXIOM to finish its review", "dim")
		return finish()
	end
	if Engine.World.hasActive(s, "instability") and Util.fnv1a(line .. ":" .. s.tick) % 3 == 0 then
		io.out(string.format("T-11: response timeout from ORRERY-1 after %d.%d s; retrying", 1 + s.tick % 4, (s.tick * 7) % 10), "warn")
	end
	local need = cmd and (cmd.minClearance or 1) or 1
	if not cmd or (cmd.secret and need > s.clearance) then
		io.err("orrery: " .. name .. ": command not found")
	elseif need > s.clearance then
		io.err(cmd.name .. ": permission denied (requires C" .. need .. ")")
		io.intent({ type = "access/denied", target = "cmd:" .. cmd.name })
	else
		local ok, e = pcall(cmd.run, args, { s = s, cwd = cwd, history = env.history, vfs = env.vfs, cols = env.cols or 80 }, io)
		if not ok then
			io.err(cmd.name .. ": internal fault: " .. tostring(e))
		end
	end
	return finish()
end

-- ---------------------------------------------------------------- completion

local function commonPrefix(xs)
	if #xs == 0 then
		return ""
	end
	local p = xs[1]
	for _, x in ipairs(xs) do
		while not Util.startsWith(x, p) do
			p = string.sub(p, 1, -2)
		end
	end
	return p
end

local function completePath(before, current, env, dirsOnly)
	local s = env.s
	local slash = nil
	for i = #current, 1, -1 do
		if string.sub(current, i, i) == "/" then
			slash = i
			break
		end
	end
	local dirPart = slash and string.sub(current, 1, slash) or ""
	local stem = slash and string.sub(current, slash + 1) or current
	local abs = Vfs.normalize(dirPart ~= "" and dirPart or ".", env.cwd, env.vfs.home)
	local r = env.vfs:lookup(abs, s.clearance, s.flagSet)
	if not r.ok or r.node.kind ~= "dir" or (r.node.clearance or 1) > s.clearance then
		return { input = before .. current, options = {} }
	end
	local entries = {}
	for _, e in ipairs(env.vfs:list(r.node, string.sub(stem, 1, 1) == ".", s.flagSet)) do
		if (not dirsOnly or e.kind == "dir") and Util.startsWith(e.name, stem) then
			table.insert(entries, e.kind == "dir" and e.name .. "/" or e.name)
		end
	end
	if #entries == 1 then
		local only = entries[1]
		return { input = before .. dirPart .. only .. (Util.endsWith(only, "/") and "" or " "), options = {} }
	end
	local common = commonPrefix(entries)
	return { input = before .. dirPart .. (#common > #stem and common or stem), options = #entries > 1 and entries or {} }
end

function Shell.complete(input: string, env)
	local s = env.s
	input = string.sub(input, 1, MAX_LINE)
	local endsWithSpace = string.match(input, "%s$") ~= nil
	local words = Util.words(input)
	local current = endsWithSpace and "" or (words[#words] or "")
	local before = string.sub(input, 1, #input - #current)
	local position = endsWithSpace and #words or math.max(0, #words - 1)
	local candidates = {}
	if position == 0 then
		for _, c in ipairs(COMMANDS) do
			if (not c.secret or s.flagSet["cmd:" .. c.name]) and (c.minClearance or 1) <= s.clearance then
				table.insert(candidates, c.name)
			end
		end
	else
		local cmd = BY_NAME[string.lower(words[1] or "")]
		local kind = cmd and cmd.completes
		if kind == "command" then
			for _, c in ipairs(COMMANDS) do
				if not c.secret then
					table.insert(candidates, c.name)
				end
			end
		elseif kind == "doc" then
			if position == 1 and not string.match(current, "^%a%a%a%-") then
				candidates = { "read" }
			else
				for _, d in ipairs(H.Archive.all(s)) do
					table.insert(candidates, d.id)
				end
			end
		elseif kind == "node" then
			for _, n in ipairs(Data.topo.nodes) do
				if n.clearance <= s.clearance and s.net.nodeStatus[n.index] ~= "hidden" then
					table.insert(candidates, n.id)
				end
			end
		elseif kind == "proc" then
			for _, p in ipairs(s.procs.list) do
				table.insert(candidates, p.name)
			end
		elseif kind == "mail" then
			for _, m in ipairs(s.world.mail) do
				table.insert(candidates, Engine.World.mailHandle(m))
			end
		elseif kind == "path" or kind == "dir" then
			return completePath(before, current, env, kind == "dir")
		end
	end
	local matches = {}
	local lc = string.lower(current)
	for _, c in ipairs(candidates) do
		if Util.startsWith(string.lower(c), lc) then
			table.insert(matches, c)
		end
	end
	if #matches == 1 then
		return { input = before .. matches[1] .. " ", options = {} }
	end
	local common = commonPrefix(matches)
	return { input = #common > #current and before .. common or input, options = #matches > 1 and matches or {} }
end

Shell.Net = Net
return Shell
