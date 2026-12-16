-- Runs the real terminal client (Terminal.client.luau) and the real server (Main.server.luau)
-- together against stand-ins for the Roblox engine: instances with property-changed signals,
-- remotes wired client to server, a coroutine scheduler for task.*, and a virtual clock.
-- It cannot show how the screen looks; it catches runtime faults and checks the wiring:
-- boot, typing a command, Tab, history, clearing, the line cap, reboot and the LACUNA overlay.

local passed, failed = 0, 0
local function check(cond, what, detail)
	if cond then
		passed += 1
	else
		failed += 1
		print("FAIL: " .. what .. (detail and ("\n" .. tostring(detail)) or ""))
	end
end

-- ---------------------------------------------------------------- clock and scheduler
local now = 0
local realOs = os
local epoch = realOs.time()
os = setmetatable({
	clock = function()
		return now
	end,
	-- The server's wall clock follows the virtual clock too.
	time = function(t)
		return t and realOs.time(t) or epoch + math.floor(now)
	end,
}, { __index = realOs })

local sleeping = {} -- { co, at, args }
local faults = {}

local function resume(co, ...)
	local ok, req = coroutine.resume(co, ...)
	if not ok then
		table.insert(faults, debug.traceback(co, tostring(req)))
		return
	end
	if coroutine.status(co) ~= "dead" then
		table.insert(sleeping, { co = co, at = (type(req) == "number" and req or now) })
	end
end

task = {
	wait = function(t)
		local start = now
		coroutine.yield(now + (t or 1 / 60))
		return now - start
	end,
	spawn = function(fn, ...)
		local co = type(fn) == "thread" and fn or coroutine.create(fn)
		resume(co, ...)
		return co
	end,
	defer = function(fn, ...)
		local args = table.pack(...)
		local co = coroutine.create(function()
			fn(table.unpack(args, 1, args.n))
		end)
		table.insert(sleeping, { co = co, at = now })
		return co
	end,
}
warn = function() end

-- ---------------------------------------------------------------- datatypes
local Vector2Meta = {}
Vector2Meta.__index = function(v, k)
	if k == "Magnitude" then
		return math.sqrt(v.X * v.X + v.Y * v.Y)
	end
	return nil
end
Vector2Meta.__sub = function(a, b)
	return Vector2.new(a.X - b.X, a.Y - b.Y)
end
Vector2Meta.__add = function(a, b)
	return Vector2.new(a.X + b.X, a.Y + b.Y)
end
Vector2 = {
	new = function(x, y)
		return setmetatable({ X = x or 0, Y = y or 0 }, Vector2Meta)
	end,
}
UDim2 = {
	new = function(xs, xo, ys, yo)
		return { xs = xs, xo = xo, ys = ys, yo = yo }
	end,
	fromScale = function(x, y)
		return { xs = x, xo = 0, ys = y, yo = 0 }
	end,
}
UDim = {
	new = function(s, o)
		return { s = s, o = o }
	end,
}
Color3 = {
	fromRGB = function(r, g, b)
		return { r = r, g = g, b = b }
	end,
	new = function(r, g, b)
		return { r = r * 255, g = g * 255, b = b * 255 }
	end,
}
local enumCache = {}
local function enumNode(path)
	if enumCache[path] then
		return enumCache[path]
	end
	local node = setmetatable({ __enum = path }, {
		__index = function(_, k)
			return enumNode(path .. "." .. k)
		end,
		__tostring = function()
			return path
		end,
	})
	enumCache[path] = node
	return node
end
Enum = enumNode("Enum")

-- ---------------------------------------------------------------- signals and instances
local function signal()
	local s = { fns = {} }
	function s:Connect(fn)
		local entry = { fn = fn, live = true }
		table.insert(self.fns, entry)
		return {
			Disconnect = function()
				entry.live = false
			end,
		}
	end
	function s:Fire(...)
		for _, e in ipairs(table.clone(self.fns)) do
			if e.live then
				task.spawn(e.fn, ...)
			end
		end
	end
	return s
end

local EVENTS = { FocusLost = true, Focused = true, InputBegan = true, InputEnded = true, Activated = true, OnClientEvent = true }
local DEFAULTS = { Enabled = true, Visible = true, TextEditable = true, Text = "", LayoutOrder = 0 }
local focused = nil
local instances = {}

local function children(inst)
	return rawget(inst, "__children")
end

local Instance_methods = {}
function Instance_methods:GetPropertyChangedSignal(prop)
	local sigs = rawget(self, "__changed")
	sigs[prop] = sigs[prop] or signal()
	return sigs[prop]
end
function Instance_methods:FindFirstChild(name)
	for _, c in ipairs(children(self)) do
		if c.Name == name then
			return c
		end
	end
	return nil
end
function Instance_methods:WaitForChild(name)
	while true do
		local c = self:FindFirstChild(name)
		if c then
			return c
		end
		task.wait(0.1)
	end
end
function Instance_methods:GetChildren()
	return table.clone(children(self))
end
function Instance_methods:Destroy()
	self.Parent = nil
	rawset(self, "__destroyed", true)
end
function Instance_methods:IsFocused()
	return focused == self
end
function Instance_methods:CaptureFocus()
	if focused and focused ~= self then
		focused:ReleaseFocus()
	end
	focused = self
end
function Instance_methods:ReleaseFocus()
	if focused == self then
		focused = nil
		self.FocusLost:Fire(false)
	end
end
function Instance_methods:InvokeServer(...)
	local handler = self.OnServerInvoke
	assert(handler, "no server handler for " .. self.Name)
	return handler(Players.LocalPlayer, ...)
end
function Instance_methods:FireClient(_p, ...)
	self.OnClientEvent:Fire(...)
end

local function computed(inst, k)
	if k == "AbsoluteSize" then
		if inst.ClassName == "TextLabel" and inst.Name == "Prompt" then
			return Vector2.new(#inst.Text * 10, 20)
		end
		return Vector2.new(1000, 600)
	elseif k == "AbsoluteWindowSize" then
		return Vector2.new(1000, 600)
	elseif k == "AbsoluteCanvasSize" then
		return Vector2.new(1000, #children(inst) * 20)
	end
	return nil
end

local InstanceMeta = {}
InstanceMeta.__index = function(inst, k)
	local props = rawget(inst, "__props")
	if props[k] ~= nil then
		return props[k]
	end
	if Instance_methods[k] then
		return Instance_methods[k]
	end
	if EVENTS[k] then
		props[k] = signal()
		return props[k]
	end
	local c = computed(inst, k)
	if c ~= nil then
		return c
	end
	if DEFAULTS[k] ~= nil then
		return DEFAULTS[k]
	end
	for _, c in ipairs(children(inst)) do
		if c.Name == k then
			return c
		end
	end
	if k == "Parent" or k == "OnServerInvoke" or k == "CanvasPosition" then
		return k == "CanvasPosition" and Vector2.new(0, 0) or nil
	end
	error("read of unset property " .. tostring(k) .. " on " .. tostring(props.Name), 2)
end
InstanceMeta.__newindex = function(inst, k, v)
	local props = rawget(inst, "__props")
	if k == "Parent" then
		local old = props.Parent
		if old then
			local list = children(old)
			for i, c in ipairs(list) do
				if c == inst then
					table.remove(list, i)
					break
				end
			end
		end
		if v then
			table.insert(children(v), inst)
		end
	end
	if rawget(inst, "__destroyed") and k ~= "Parent" then
		error("write to destroyed instance " .. tostring(props.Name) .. "." .. k, 2)
	end
	props[k] = v
	local sig = rawget(inst, "__changed")[k]
	if sig then
		sig:Fire()
	end
end

local function make(class, name)
	local inst = setmetatable({ __props = { ClassName = class, Name = name or class }, __children = {}, __changed = {} }, InstanceMeta)
	table.insert(instances, inst)
	return inst
end
Instance = {
	new = function(class)
		return make(class)
	end,
}

-- ---------------------------------------------------------------- services
local store = {}
local function copy(v)
	if type(v) ~= "table" then
		return v
	end
	local t = {}
	for k, x in pairs(v) do
		t[k] = copy(x)
	end
	return t
end
local DataStoreService = {
	GetDataStore = function()
		return {
			GetAsync = function(_, key)
				return copy(store[key])
			end,
			SetAsync = function(_, key, value)
				store[key] = copy(value)
			end,
			RemoveAsync = function(_, key)
				store[key] = nil
			end,
			UpdateAsync = function(_, key, fn)
				local new = fn(copy(store[key]))
				if new ~= nil then
					store[key] = copy(new)
				end
				return copy(new)
			end,
		}
	end,
}

Players = { CharacterAutoLoads = true, PlayerRemoving = signal() }
local function newPlayer(userId)
	local p = make("Player", "operator" .. userId)
	p.UserId = userId
	p.Parent = make("Players", "Players")
	make("PlayerGui", "PlayerGui").Parent = p
	return p
end

local function newUIS(phone)
	local u = make("UserInputService", "UserInputService")
	u.TouchEnabled = phone == true
	u.KeyboardEnabled = phone ~= true
	u.OnScreenKeyboardVisible = false
	u.OnScreenKeyboardPosition = Vector2.new(0, 0)
	u.IsKeyDown = function()
		return false
	end
	return u
end

local RunService = {
	Heartbeat = signal(),
	RenderStepped = signal(),
	IsStudio = function()
		return true
	end,
}
local ReplicatedStorage = make("ReplicatedStorage", "ReplicatedStorage")
local services = {
	Players = Players,
	RunService = RunService,
	DataStoreService = DataStoreService,
	ReplicatedStorage = ReplicatedStorage,
	UserInputService = newUIS(),
	StarterGui = { SetCoreGuiEnabled = function() end },
	TextService = {
		GetTextSize = function(_, text, size)
			return Vector2.new(#text * size * 0.6, size)
		end,
	},
}
game = {
	GetService = function(_, name)
		return assert(services[name], "service " .. name)
	end,
	BindToClose = function() end,
	JobId = "client-test",
}

local function run(seconds)
	local stop = now + seconds
	while now < stop do
		now += 1 / 60
		RunService.Heartbeat:Fire(1 / 60)
		RunService.RenderStepped:Fire(1 / 60)
		local due = {}
		local keep = {}
		for _, s in ipairs(sleeping) do
			if s.at <= now then
				table.insert(due, s)
			else
				table.insert(keep, s)
			end
		end
		sleeping = keep
		for _, s in ipairs(due) do
			resume(s.co)
		end
	end
end

-- ---------------------------------------------------------------- helpers
local function find(root, name)
	for _, c in ipairs(children(root)) do
		if c.Name == name then
			return c
		end
		local f = find(c, name)
		if f then
			return f
		end
	end
	return nil
end

local client = {}
local function screen()
	local out = find(client.gui, "Output")
	local labels = {}
	for _, c in ipairs(children(out)) do
		if c.ClassName == "TextLabel" then
			table.insert(labels, c)
		end
	end
	table.sort(labels, function(a, b)
		return a.LayoutOrder < b.LayoutOrder
	end)
	local text = {}
	for _, l in ipairs(labels) do
		table.insert(text, l.Text)
	end
	return table.concat(text, "\n"), #labels
end
local function contains(hay, needle)
	return string.find(hay, needle, 1, true) ~= nil
end
local function typeLine(line)
	client.box.Text = line
	client.box.FocusLost:Fire(true)
	run(0.5)
end
local function key(code)
	services.UserInputService.InputBegan:Fire({ UserInputType = Enum.UserInputType.Keyboard, KeyCode = code, Position = Vector2.new(0, 0) })
	run(0.1)
end

local function startClient(player, phone)
	Players.LocalPlayer = player
	services.UserInputService = newUIS(phone)
	focused = nil
	task.spawn(function()
		__defs["client/Terminal"](nil)
	end)
	run(0.1)
	client.gui = player.PlayerGui:FindFirstChild("OrreryTerminal")
	client.box = client.gui and find(client.gui, "Line")
	client.status = client.gui and find(client.gui, "Status")
end

-- ---------------------------------------------------------------- run
task.spawn(function()
	module("server/Main")
end)
run(0.1)

-- A new operator.
local p1 = newPlayer(1001)
startClient(p1)
check(client.gui ~= nil and client.box ~= nil, "terminal built in PlayerGui")
run(20) -- the full first-link boot sequence
local text = screen()
check(contains(text, "IDENTITY ACCEPTED"), "boot sequence plays", text)
check(contains(text, "Type 'help' for commands."), "greeting ends with the help hint")
check(contains(client.status.Text, "ORRERY/K") and contains(client.status.Text, "CINDER"), "status bar filled", client.status.Text)
check(client.box:IsFocused(), "command line focused after boot")

typeLine("help")
text = screen()
check(contains(text, "help") and contains(text, "whoami"), "help prints the command list")

typeLine("whoami")
check(string.match(screen(), "OQC%-%u%u%-%d%d%d%-%d%d") ~= nil, "whoami prints the operator id")

client.box.Text = "whoa\t"
run(0.3)
check(client.box.Text == "whoami ", "Tab completes", client.box.Text)
client.box.Text = ""

key(Enum.KeyCode.Up)
check(client.box.Text == "whoami", "Up recalls the last command", client.box.Text)
key(Enum.KeyCode.Up)
check(client.box.Text == "help", "Up again goes further back", client.box.Text)
key(Enum.KeyCode.Down)
check(client.box.Text == "whoami", "Down comes forward", client.box.Text)
client.box.Text = ""

client.box.Text = string.rep("x", 900)
run(0.1)
check(#client.box.Text == 512, "input capped at 512", #client.box.Text)
client.box.Text = "echo one\ntwo"
run(0.1)
check(not string.find(client.box.Text, "\n"), "pasted newlines flattened", client.box.Text)
client.box.Text = ""

typeLine("clear")
local _, count = screen()
check(count <= 2, "clear empties the screen", count)

-- Fill past the line cap; old lines are dropped.
for _ = 1, 30 do
	typeLine("cat /etc/orrery.conf")
	typeLine("help")
end
local _, lines = screen()
check(lines <= 1000 and lines > 500, "output capped at 1000 lines", lines)

typeLine("reboot")
run(8)
text = screen()
check(contains(text, "IDENTITY ACCEPTED") or contains(text, "warm"), "reboot plays a boot", string.sub(text, 1, 400))
typeLine("whoami")
check(string.match(screen(), "OQC%-") ~= nil, "commands work after reboot")

-- Status pushes keep arriving and the clock keeps running.
local before = client.status.Text
run(3)
check(client.status.Text ~= before, "status bar clock runs", client.status.Text)

-- Studio QA shortcuts.
typeLine(":qa")
check(contains(screen(), ":qa clearance"), "qa help in Studio")
typeLine(":qa event intruder")
typeLine("who")
check(contains(screen(), "T-11b"), "qa forces an event")
typeLine(":qa clearance 4")
run(1.5)
check(contains(client.status.Text, "C4"), "qa sets clearance", client.status.Text)
typeLine("clear")
typeLine("tallow")
check(contains(screen(), "LACUNA"), "C4 commands open after qa", screen())

Players.PlayerRemoving:Fire(p1)
run(0.5)
check(store["operator_1001"] ~= nil and store["operator_1001"].open == false, "saved and unlocked on leave")

-- An UMBRA operator reaches LACUNA.
local Engine = module("server/Orrery/Engine")
local Util = module("server/Orrery/Util")
store["operator_2002"] = {
	v = 1,
	record = { operator = Engine.formatOperator("KV", 512), seed = 4242, session = 6, firstContact = Util.nowMs() - 86400000 * 3, clearance = 5, flags = {} },
	history = { "status" },
	lastSeen = Util.nowMs() - 60000,
}
local p2 = newPlayer(2002)
startClient(p2)
run(8)
check(contains(client.status.Text, "UMBRA"), "returning UMBRA operator", client.status.Text)
key(Enum.KeyCode.Up)
check(client.box.Text == "status", "history restored from the save", client.box.Text)
client.box.Text = ""
typeLine("lacuna")
run(0.5)
local overlay = client.gui:FindFirstChild("Lacuna")
check(overlay ~= nil, "LACUNA takes the screen")
if overlay then
	local entry
	for _, c in ipairs(children(overlay)) do
		if c.ClassName == "TextBox" then
			entry = c
		end
	end
	check(entry ~= nil and entry:IsFocused(), "LACUNA line focused")
	run(0.2)
	local clocks = {}
	for _, c in ipairs(children(overlay)) do
		if c.ClassName == "TextLabel" then
			table.insert(clocks, c.Text)
		end
	end
	check(contains(table.concat(clocks, "\n"), "SECOND") and contains(table.concat(clocks, "\n"), "+11.0"), "clocks drawn with the lead", table.concat(clocks, "\n"))
	entry.Text = "the clock is right"
	entry.FocusLost:Fire(true)
	run(4)
	local all = {}
	for _, c in ipairs(children(overlay)) do
		if c.ClassName == "TextLabel" then
			table.insert(all, c.Text)
		end
	end
	check(contains(table.concat(all, "\n"), "THE CLOCK IS RIGHT") and contains(table.concat(all, "\n"), "in step"), "message sent and the clocks fall into step", table.concat(all, "\n"))
	services.UserInputService.InputBegan:Fire({ UserInputType = Enum.UserInputType.Keyboard, KeyCode = Enum.KeyCode.Escape })
	run(0.3)
	check(client.gui:FindFirstChild("Lacuna") == nil, "Escape returns to the terminal")
	check(client.box:IsFocused(), "focus back on the command line")
	typeLine("lacuna")
	check(contains(screen(), "received 1986-02-11"), "LACUNA remembers the message")
end

-- A phone: no keyboard until asked for, touch keys, and the line rises above the keyboard.
local p3 = newPlayer(3003)
startClient(p3, true)
run(1)
ReplicatedStorage.OrreryRemotes.Push:FireClient(p3, { lines = { { text = "HELD-NOTICE", tone = "warn" } } })
run(0.2)
check(not contains(screen(), "HELD-NOTICE"), "notices wait while the boot plays")
run(20)
local booted = screen()
local a, b = string.find(booted, "IDENTITY ACCEPTED", 1, true), string.find(booted, "HELD-NOTICE", 1, true)
check(a and b and b > a, "held notices appear after the boot", booted)
check(not client.box:IsFocused(), "phone: keyboard not forced open after boot")
local keys = find(client.gui, "Keys")
local labels = {}
for _, b in ipairs(keys and children(keys) or {}) do
	if b.ClassName == "TextButton" then
		labels[b.Text] = b
	end
end
check(labels.RUN and labels.TAB and labels.KBD, "phone: touch keys present")
services.UserInputService.InputBegan:Fire({ UserInputType = Enum.UserInputType.Touch, Position = Vector2.new(100, 100) })
services.UserInputService.InputEnded:Fire({ UserInputType = Enum.UserInputType.Touch, Position = Vector2.new(103, 101) })
run(0.2)
check(client.box:IsFocused(), "phone: a tap opens the keyboard")
client.box:ReleaseFocus()
run(0.2)
check(not client.box:IsFocused(), "phone: the keyboard can be put away")
services.UserInputService.InputBegan:Fire({ UserInputType = Enum.UserInputType.Touch, Position = Vector2.new(100, 100) })
services.UserInputService.InputEnded:Fire({ UserInputType = Enum.UserInputType.Touch, Position = Vector2.new(100, 300) })
run(0.2)
check(not client.box:IsFocused(), "phone: scrolling does not open the keyboard")
local input = find(client.gui, "Input")
local y0 = input.Position.yo
services.UserInputService.OnScreenKeyboardPosition = Vector2.new(0, 350)
services.UserInputService.OnScreenKeyboardVisible = true
run(0.2)
check(input.Position.yo < y0, "phone: command line moves above the keyboard", tostring(y0) .. " -> " .. tostring(input.Position.yo))
client.box.Text = "whoami"
labels.RUN.Activated:Fire()
run(0.5)
check(string.match(screen(), "OQC%-") ~= nil, "phone: RUN key runs the line")

check(#faults == 0, "no runtime faults in client or server", table.concat(faults, "\n\n"))

print(string.format("%d passed, %d failed", passed, failed))
if failed > 0 then
	error("tests failed")
end
