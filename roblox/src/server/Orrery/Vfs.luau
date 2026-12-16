--!nocheck
-- The virtual filesystem: the tree exported from the web build, plus the files whose text
-- depends on the operator (their home, the boot log, the lacunae list). Paths and
-- permissions behave as they do in the browser.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)

local Vfs = {}
Vfs.__index = Vfs

local stamp = Util.stamp

-- ---------------------------------------------------------------- operator-specific files

local ORRERY_CONF = [[# orrery.conf
host            ORRERY-1
site            B4/RACK-11-14
clock.master    hydrogen-maser:0
clock.secondary clk2           # discard
clk2.policy     discard        # AXIOM 2026-03-01
nvram.format    1
terminals       T-01..T-14
t11.operator    ${OPERATOR}
archive.mount   /ledger
spool.warden    /var/spool/warden   # do not remove; see 1983 install notes]]

local function flagValue(ctx, prefix: string): string?
	for _, f in ipairs(ctx.flags) do
		if Util.startsWith(f, prefix) then
			return string.sub(f, #prefix + 1)
		end
	end
	return nil
end

local DYN = {}

DYN["/etc/orrery.conf"] = function(ctx)
	return Util.replaceAll(ORRERY_CONF, "${OPERATOR}", string.lower(ctx.operator))
end

DYN["/etc/hosts"] = function(_ctx)
	local rows = {}
	local relays = 0
	for _, n in ipairs(Data.topo.nodes) do
		if n.kind == "relay" then
			relays += 1
		else
			table.insert(rows, Util.padEnd(n.id, 12) .. " " .. Util.padEnd(n.kind, 9) .. " " .. (n.clearance > 1 and "# restricted" or n.name))
		end
	end
	return "# /etc/hosts: ORRERY network, static entries. Relays are listed by netd ("
		.. relays
		.. " at last count).\n# Generated 2026-09-18. Do not add entries by hand; AXIOM compares this file against the node table.\n"
		.. table.concat(rows, "\n")
		.. "\n"
end

DYN["~/notes.txt"] = function(ctx)
	return "T-11 operator notes\nAssigned: "
		.. ctx.operator
		.. "\n\n- The archive is in /ledger. The terminal can search it too: archive <words>\n- 'clearance' shows where you stand. Reviews are by request.\n- Leave the clocks alone.\n"
end

DYN["~/.handover"] = function(ctx)
	return [[If you are reading this, they gave you my desk.

They will tell you I left. Read the memo, it says "released from duty", which is what they say.

Three things, because nobody told me:

1. Clearance does not come with time. AXIOM reviews you when you ask, and they look at
   what you have actually read. Read the boot log, /var/log/boot.log, all of it.
   Read at least three files in the archive. Then run: clearance request

2. Nothing on this machine is deleted. If a directory looks empty, ask it again with ls -a.

3. The second clock is not broken. Count how far ahead it is.

The account you are logged in as is ]] .. ctx.operator .. [[. Look at when the terminal says you first
connected, and then look at the oldest entries in the register when you can.
I am sorry. I ran out of time to check.

M.R.]]
end

DYN["/var/log/boot.log"] = function(ctx)
	local t = ctx.time
	local function line(ms, s)
		return "[" .. stamp(ms) .. "] " .. s
	end
	local U = Util.utcMs
	return table.concat({
		line(U(1983, 11, 7, 4, 42, 0), "ORRERY/K 1.0 first light. Installed by FOUNDRY for the Directorate."),
		line(U(1983, 11, 7, 4, 42, 11), "account table created: root warden sight ledger"),
		line(U(2019, 4, 30, 1, 0, 0), "ORRERY/K 7.0 refit complete. Register migrated, 1,912 entries."),
		line(U(2026, 11, 2, 9, 14, 0), "T-11 operator mreyes disabled"),
		line(U(2026, 12, 1, 3, 11, 0), "T-11 session opened: user warden, auth none"),
		line(U(2026, 12, 1, 3, 11, 11), "T-11 session closed: user warden, 11 s"),
		line(ctx.firstContact, "T-11 operator " .. ctx.operator .. " enrolled"),
		line(t - 6000, "kernel 7.3.1-q4 up, session " .. ctx.session),
		line(t - 5200, "mem: 8 banks, 65536 MiB, verified"),
		line(t - 4100, "crypt: channel keyed, fingerprint verified"),
		line(t - 3000, "auth: " .. ctx.operator .. " accepted"),
		line(t + 11040, "w̷a̷r̷d̷e̷n̷: still here. you are early."),
	}, "\n")
end

DYN["/var/log/auth.log"] = function(ctx)
	return table.concat({
		"[2026-11-02 09:14:00] usermod: mreyes disabled by axiom",
		"[2026-12-01 03:11:00] login: warden on T-11 (no authentication)",
		"[2026-12-01 03:11:11] logout: warden on T-11",
		"[" .. stamp(ctx.firstContact) .. "] useradd: " .. ctx.operator .. " on T-11",
		"[" .. stamp(ctx.time - 3000) .. "] login: " .. ctx.operator .. " on T-11 (session " .. ctx.session .. ")",
	}, "\n")
end

DYN["/home/mreyes/dates.txt"] = function(ctx)
	return "the series converges on a single instant.\nI did it by hand three times. the instant is not in the past.\n\n  "
		.. stamp(ctx.firstContact)
		.. " Z\n\nthat is when someone first sits at T-11 after me.\nI asked who. they released me the next morning.\n-- m.r.\n"
end

DYN["/ledger/.lacunae/open.list"] = function(ctx)
	local msg = flagValue(ctx, "lacuna:msg:")
	return table.concat({
		"# open lacunae: precursors with no echo, oldest first. LEDGER.",
		msg and ('PRC-1986-0007  KV  1986-02-11 02:51:06  CLOSED  echo: T-11 "' .. msg .. '"')
			or "PRC-1986-0007  KV  1986-02-11 02:51:06  OPEN    no echo in 40 years",
		"PRC-1991-0233  HL  1991-07-30 11:04:00  OPEN",
		"PRC-1997-0012  HL  1997-03-02 19:40:22  OPEN    station log dated 2031",
		"PRC-2003-0871  TR  2003-10-14 02:51:06  OPEN",
		"PRC-2014-4410  MB  2014-05-05 05:05:05  OPEN",
		"PRC-2026-????  --  ----------           PENDING the convergence",
		"",
	}, "\n")
end

DYN["/var/spool/warden/README"] = function(ctx)
	return "this spool belongs to the account that was here before the Office.\nit receives at T-11. it has received from T-11 since 1983.\n\nthe operator who writes from T-11 signs as "
		.. ctx.operator
		.. ".\nthe account that reads it is called warden because someone has to keep the door.\nyou are both. that is not a riddle. it is a shift pattern.\n"
end

-- Archived logs: placeholders {operator}, {first}, {second}.
local function fillLog(s: string, ctx): string
	s = Util.replaceAll(s, "{operator}", ctx.operator)
	s = Util.replaceAll(s, "{first}", stamp(ctx.firstContact))
	s = Util.replaceAll(s, "{second}", stamp(math.floor((ctx.time + 11040) / 1000) * 1000))
	return s
end
Vfs.fillLog = fillLog

for _, a in ipairs(Data.logs) do
	DYN[a.path] = function(ctx)
		local out = table.create(#a.lines)
		for i, l in ipairs(a.lines) do
			out[i] = Util.padStart(tostring(l.seq), 5, "0") .. " [" .. fillLog(l.stamp, ctx) .. "] " .. Util.padEnd(l.src, 9) .. " " .. fillLog(l.text, ctx)
		end
		return table.concat(out, "\n")
	end
end

-- ---------------------------------------------------------------- the tree

function Vfs.homeName(operator: string): string
	return string.lower(operator)
end

function Vfs.homeOf(operator: string): string
	return "/home/" .. Vfs.homeName(operator)
end

local function cloneTree(node, home: string, firstDate: string)
	local copy = table.clone(node)
	if copy.name == "{home}" then
		copy.name = home
	end
	if copy.mtime == "{first}" then
		copy.mtime = firstDate
	end
	if copy.children then
		local kids = {}
		for i, c in ipairs(copy.children) do
			kids[i] = cloneTree(c, home, firstDate)
		end
		copy.children = kids
	end
	return copy
end

-- commands: names for /bin.
function Vfs.new(operator: string, firstContact: number, commands: { string })
	local self = setmetatable({}, Vfs)
	self.operator = operator
	self.home = Vfs.homeOf(operator)
	local firstDate = Util.isoDate(firstContact)
	self.root = cloneTree(Data.filesystem, Vfs.homeName(operator), firstDate)
	for _, c in ipairs(self.root.children) do
		if c.name == "bin" then
			for _, name in ipairs(commands) do
				table.insert(c.children, { kind = "file", name = name, content = "", binary = true, mtime = "2019-04-30" })
			end
		elseif c.name == "home" then
			for _, h in ipairs(c.children) do
				if h.name == Vfs.homeName(operator) then
					h.mtime = firstDate
				end
			end
		end
	end
	return self
end

function Vfs.normalize(path: string, cwd: string, home: string): string
	local p = Util.trim(path)
	if p == "~" or Util.startsWith(p, "~/") then
		p = home .. string.sub(p, 2)
	end
	local abs = string.sub(p, 1, 1) == "/" and p or (cwd .. "/" .. p)
	local parts = {}
	for _, seg in ipairs(Util.split(abs, "/")) do
		if seg == "" or seg == "." then
			continue
		elseif seg == ".." then
			table.remove(parts)
		else
			table.insert(parts, seg)
		end
	end
	return "/" .. table.concat(parts, "/")
end

function Vfs.tilde(path: string, home: string): string
	if path == home then
		return "~"
	end
	if Util.startsWith(path, home .. "/") then
		return "~" .. string.sub(path, #home + 1)
	end
	return path
end

local function exists(n, flagSet): boolean
	return n.requires == nil or flagSet[n.requires] == true
end

-- Walks to a path. Directories above clearance cannot be entered; a file above clearance
-- is found (so ls lists it) but reports denied when read.
-- Returns { ok = true, node, path } or { ok = false, error = "missing"|"denied"|"notdir", path, need }.
function Vfs:lookup(path: string, clearance: number, flagSet)
	local node = self.root
	local walked = ""
	local parts = {}
	for _, seg in ipairs(Util.split(path, "/")) do
		if seg ~= "" then
			table.insert(parts, seg)
		end
	end
	for _, part in ipairs(parts) do
		if node.kind ~= "dir" then
			return { ok = false, error = "notdir", path = walked }
		end
		if (node.clearance or 1) > clearance then
			return { ok = false, error = "denied", path = walked == "" and "/" or walked, need = node.clearance or 1 }
		end
		local nxt = nil
		for _, c in ipairs(node.children) do
			if c.name == part and exists(c, flagSet) then
				nxt = c
				break
			end
		end
		walked ..= "/" .. part
		if not nxt then
			return { ok = false, error = "missing", path = walked }
		end
		node = nxt
	end
	return { ok = true, node = node, path = "/" .. table.concat(parts, "/") }
end

-- Children visible to a listing. Hidden entries need `all`.
function Vfs:list(dir, all: boolean, flagSet)
	local out = {}
	for _, c in ipairs(dir.children) do
		if exists(c, flagSet) and (all or not (c.hidden or string.sub(c.name, 1, 1) == ".")) then
			table.insert(out, c)
		end
	end
	return out
end

function Vfs:read(file, ctx): string
	if file.dyn then
		local gen = DYN[file.dyn]
		return gen and gen(ctx) or ""
	end
	return file.content or ""
end

return Vfs
