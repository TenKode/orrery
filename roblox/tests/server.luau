-- Runs Main.server.luau against stand-ins for the Roblox services it uses: remotes, players,
-- Heartbeat and an in-memory DataStore. Checks the wiring a player's client relies on.

local passed, failed = 0, 0
local function check(cond, what, detail)
	if cond then
		passed += 1
	else
		failed += 1
		print("FAIL: " .. what .. (detail and ("\n" .. tostring(detail)) or ""))
	end
end

local function signal()
	local s = { fns = {} }
	function s:Connect(fn)
		table.insert(self.fns, fn)
		return { Disconnect = function() end }
	end
	function s:Fire(...)
		for _, fn in ipairs(self.fns) do
			fn(...)
		end
	end
	return s
end

local fired = {}
local instances = {}
Instance = {
	new = function(class)
		local inst = { ClassName = class, Name = class, children = {} }
		if class == "RemoteEvent" then
			function inst:FireClient(p, msg)
				table.insert(fired, { p = p, msg = msg })
			end
		end
		table.insert(instances, inst)
		return inst
	end,
}

local store = {}
local Players = { CharacterAutoLoads = true, PlayerRemoving = signal() }
local RunService = { Heartbeat = signal() }
local DataStoreService = {
	GetDataStore = function(_, name)
		return {
			GetAsync = function(_, key)
				return store[key]
			end,
			SetAsync = function(_, key, value)
				store[key] = value
			end,
			RemoveAsync = function(_, key)
				store[key] = nil
			end,
			UpdateAsync = function(_, key, fn)
				-- Values cross a serialisation boundary in Roblox: hand the transform a copy.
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
				local new = fn(copy(store[key]))
				if new ~= nil then
					store[key] = copy(new)
				end
				return copy(new)
			end,
		}
	end,
}
local services = { Players = Players, RunService = RunService, DataStoreService = DataStoreService, ReplicatedStorage = {} }
game = {
	GetService = function(_, name)
		return services[name]
	end,
	BindToClose = function() end,
	JobId = "server-A",
}
task = {
	wait = function() end,
	spawn = function(fn, ...)
		fn(...)
	end,
	defer = function(fn, ...)
		fn(...)
	end,
}
warn = function(...)
	print("warn:", ...)
end

module("server/Main")
check(Players.CharacterAutoLoads == false, "no avatars")
local remotes = {}
for _, inst in ipairs(instances) do
	if inst.Parent and inst.Parent.Name == "OrreryRemotes" then
		remotes[inst.Name] = inst
	end
end
check(remotes.Hello and remotes.Command and remotes.Complete and remotes.Lacuna and remotes.Push, "remotes created")

local player = { UserId = 4242, Parent = Players, Name = "tester" }
local hello = remotes.Hello.OnServerInvoke(player)
check(hello and #hello.lines > 3, "hello greets")
check(hello.status and hello.status.clearance == 1, "status in hello")
local joined = {}
for _, l in ipairs(hello.lines) do
	table.insert(joined, l.text)
end
check(string.find(table.concat(joined, "\n"), "new operator enrolled", 1, true), "first link enrols", table.concat(joined, "\n"))

local r = remotes.Command.OnServerInvoke(player, "whoami", 90)
check(r and r.lines[1] and string.match(r.lines[1].text, "^OQC%-"), "command runs", r and r.lines[1] and r.lines[1].text)
check(r.status and r.status.prompt, "command returns status")
local c = remotes.Complete.OnServerInvoke(player, "who")
check(c and c.input == "whoami ", "completion", c and c.input)
check(remotes.Command.OnServerInvoke(player, 42) == nil, "bad argument ignored")
local qa = remotes.Command.OnServerInvoke(player, ":qa clearance 5", 80)
check(qa and qa.status.clearance == 1, "qa shortcuts refused outside Studio")
remotes.Command.OnServerInvoke(player, "cat ~/.handover", 80)
local junk = remotes.Command.OnServerInvoke(player, "echo \255\254\0bad", 80)
check(junk and junk.lines and utf8.len(table.concat((function()
	local t = {}
	for _, l in ipairs(junk.lines) do
		table.insert(t, l.text)
	end
	return t
end)(), "\n")) ~= nil, "malformed input never reaches output as invalid UTF-8")
-- Rate limiting: a burst beyond the budget is refused.
local limited = false
for _ = 1, 30 do
	local x = remotes.Command.OnServerInvoke(player, "pwd", 80)
	if x and x.lines[1] and string.find(x.lines[1].text, "rate exceeded", 1, true) then
		limited = true
	end
end
check(limited, "rate limited")

RunService.Heartbeat:Fire(0.3)
check(#fired > 0, "status pushed on heartbeat")

-- Saving on leave, and restoring on return.
Players.PlayerRemoving:Fire(player)
check(store["operator_4242"] ~= nil, "record saved on leave")
local saved = store["operator_4242"]
check(saved and saved.record and saved.record.flags and #saved.record.flags > 0, "flags saved")
local hello2 = remotes.Hello.OnServerInvoke(player)
check(hello2.status.operator == saved.record.operator, "same operator after rejoin")
local joined2 = {}
for _, l in ipairs(hello2.lines) do
	table.insert(joined2, l.text)
end
check(string.find(table.concat(joined2, "\n"), "session 002", 1, true), "returning session counted", table.concat(joined2, "\n"))

-- Session lock: the record is marked open by this server while the player is here.
check(store["operator_4242"].open == true and store["operator_4242"].owner == "server-A", "record locked while playing")
-- Another server takes the operator over: this one's stale copy must not overwrite it.
store["operator_4242"].owner = "server-B"
store["operator_4242"].at = os.time()
store["operator_4242"].record.session = 99
Players.PlayerRemoving:Fire(player)
check(store["operator_4242"].owner == "server-B" and store["operator_4242"].record.session == 99, "a stale server does not overwrite a newer record")
-- A lock that is never released is taken over after a short wait.
local hello3 = remotes.Hello.OnServerInvoke(player)
check(hello3 and hello3.status.operator == saved.record.operator and store["operator_4242"].owner == "server-A", "an abandoned lock is taken over")

-- Reboot keeps the operator; purge re-enrols.
local rb = remotes.Command.OnServerInvoke(player, "reboot", 80)
local eff = rb and rb.effects and rb.effects[1]
check(eff and eff.type == "reboot" and eff.greeting, "reboot returns a fresh greeting")
check(eff and eff.greeting.status.operator == saved.record.operator, "reboot keeps the operator")
local op = saved.record.operator
local pg = remotes.Command.OnServerInvoke(player, "reboot --purge " .. op, 80)
local peff = pg and pg.effects and pg.effects[1]
check(peff and peff.type == "purge" and peff.greeting.status.operator ~= op, "purge re-enrols", peff and peff.greeting and peff.greeting.status.operator)
check(remotes.Lacuna.OnServerInvoke(player, "send", "hello").ok == false, "lacuna refused below C5")

print(string.format("%d passed, %d failed", passed, failed))
if failed > 0 then
	error("tests failed")
end
