--!nocheck
-- ORRERY server: one terminal session per player. The simulation, the archive and every
-- answer check run here; the client only draws text and sends what the player typed.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Orrery = script.Parent:WaitForChild("Orrery")
local Session = require(Orrery.Session)
local Persistence = require(Orrery.Persistence)
local Util = require(Orrery.Util)

-- A terminal has no avatar.
Players.CharacterAutoLoads = false

local remotes = Instance.new("Folder")
remotes.Name = "OrreryRemotes"
local function remote(class, name)
	local r = Instance.new(class)
	r.Name = name
	r.Parent = remotes
	return r
end
local Hello = remote("RemoteFunction", "Hello")
local Command = remote("RemoteFunction", "Command")
local Complete = remote("RemoteFunction", "Complete")
local Lacuna = remote("RemoteFunction", "Lacuna")
local Push = remote("RemoteEvent", "Push")
remotes.Parent = ReplicatedStorage

local sessions = {} -- [Player] = { sess, stored, lastStatus, budget, lastRefill, saving }
local AUTOSAVE_S = 30 -- DataStores allow one write per key every 6 s; batch progress instead
local RATE = 10 -- calls per second, burst

local function persist(p, entry, release: boolean?)
	if not entry.stored then
		return
	end
	-- A save already running is waited for, so a final save on leave is never skipped.
	while entry.saving do
		task.wait(0.1)
	end
	entry.saving = true
	-- Cleared first: changes made while the write is in flight keep the record dirty.
	entry.sess.s.dirty = false
	local ok = Persistence.save(p.UserId, entry.sess:record(), entry.sess.history, Util.nowMs(), release)
	if not ok then
		entry.sess.s.dirty = true
	end
	entry.saving = false
end

local function startSession(p, data, available, salt)
	local now = Util.nowMs()
	local absent = data and data.lastSeen and math.max(0, now - data.lastSeen) or 0
	local sess = Session.new(data and data.record or nil, {
		seedSource = Util.fnv1a(tostring(p.UserId) .. ":" .. now .. ":" .. tostring(salt or "")),
		now = now,
		absentMs = absent,
		history = data and data.history or {},
		yield = function()
			task.wait()
		end,
	})
	return { sess = sess, stored = available, budget = RATE, lastRefill = os.clock(), lastSave = os.clock() }
end

local function allow(entry): boolean
	local t = os.clock()
	entry.budget = math.min(RATE, entry.budget + (t - entry.lastRefill) * RATE)
	entry.lastRefill = t
	if entry.budget < 1 then
		return false
	end
	entry.budget -= 1
	return true
end

local loading = {}

local function ensure(p)
	if sessions[p] then
		return sessions[p]
	end
	while loading[p] do
		task.wait(0.1)
	end
	if sessions[p] then
		return sessions[p]
	end
	loading[p] = true
	local data, available = Persistence.load(p.UserId)
	local entry = startSession(p, data, available)
	if p.Parent then
		sessions[p] = entry
	end
	loading[p] = nil
	return entry
end

local function greeting(entry)
	local lines = entry.sess:greeting()
	if not entry.stored then
		table.insert(lines, { text = "nvram: record store unavailable; this session will not be remembered.", tone = "warn" })
		table.insert(lines, { text = "(in Studio: Game Settings > Security > Enable Studio Access to API Services)", tone = "dim" })
		table.insert(lines, { text = "", tone = "normal" })
	end
	table.insert(lines, { text = "Type 'help' for commands.", tone = "dim" })
	for _, l in ipairs(entry.sess:drainNotices()) do
		table.insert(lines, l)
	end
	return {
		lines = lines,
		status = entry.sess:status(),
		history = entry.sess.history,
	}
end

Hello.OnServerInvoke = function(p)
	local entry = ensure(p)
	if entry.greeted and not allow(entry) then
		return nil
	end
	entry.greeted = true
	return greeting(entry)
end

local function setCols(entry, cols)
	if type(cols) == "number" and cols == cols then
		entry.sess.cols = math.clamp(math.floor(cols), 40, 200)
	end
end

Command.OnServerInvoke = function(p, line, cols)
	local entry = sessions[p]
	if not entry or type(line) ~= "string" then
		return nil
	end
	if not allow(entry) then
		return { lines = { { text = "lnk0: input rate exceeded; slow down", tone = "warn" } }, effects = {}, status = entry.sess:status() }
	end
	setCols(entry, cols)
	entry.sess:advance(Util.nowMs())
	local r = entry.sess:run(Util.cleanText(line, 512))
	for _, e in ipairs(r.effects) do
		if e.type == "reboot" or e.type == "purge" then
			if e.type == "purge" then
				Persistence.erase(p.UserId)
				entry = startSession(p, nil, entry.stored, entry.sess.s.operator)
			else
				persist(p, entry)
				entry = startSession(p, { record = entry.sess:record(), history = entry.sess.history }, entry.stored)
			end
			sessions[p] = entry
			persist(p, entry)
			e.greeting = greeting(entry)
		end
	end
	for _, l in ipairs(entry.sess:drainNotices()) do
		table.insert(r.lines, l)
	end
	r.status = entry.sess:status()
	return r
end

Complete.OnServerInvoke = function(p, input)
	local entry = sessions[p]
	if not entry or type(input) ~= "string" or not allow(entry) then
		return nil
	end
	return entry.sess:complete(Util.cleanText(input, 512))
end

Lacuna.OnServerInvoke = function(p, action, text)
	local entry = sessions[p]
	if not entry or not allow(entry) then
		return nil
	end
	if action == "close" then
		entry.sess:closeLacuna()
		return { ok = true }
	end
	if action ~= "send" or type(text) ~= "string" then
		return nil
	end
	local r = entry.sess:sendLacuna(Util.cleanText(text, 200))
	task.spawn(persist, p, entry)
	return r
end

Players.PlayerRemoving:Connect(function(p)
	local entry = sessions[p]
	sessions[p] = nil
	if entry then
		persist(p, entry, true)
	end
end)

game:BindToClose(function()
	local threads = {}
	for p, entry in pairs(sessions) do
		table.insert(threads, task.spawn(persist, p, entry, true))
	end
	local deadline = os.clock() + 20
	while os.clock() < deadline do
		local busy = false
		for _, entry in pairs(sessions) do
			if entry.saving then
				busy = true
			end
		end
		if not busy then
			break
		end
		task.wait(0.2)
	end
end)

-- The clock: advance every session to real time, push notices and the status bar.
local acc = 0
RunService.Heartbeat:Connect(function(dt)
	acc += dt
	if acc < 0.25 then
		return
	end
	acc = 0
	local now = Util.nowMs()
	for p, entry in pairs(sessions) do
		entry.sess:advance(now)
		local notes = entry.sess:drainNotices()
		local status = entry.sess:status()
		local key = table.concat({ status.clearance, status.unread, tostring(status.alert), tostring(status.lockdown), tostring(status.review) }, "|")
		if #notes > 0 or key ~= entry.lastStatus or os.clock() - (entry.lastStatusAt or 0) > 1 then
			entry.lastStatus = key
			entry.lastStatusAt = os.clock()
			Push:FireClient(p, { lines = notes, status = status })
		end
		-- A granted clearance is saved at once; everything else waits for the autosave.
		if status.clearance ~= entry.savedClearance then
			entry.savedClearance = status.clearance
			entry.lastSave = os.clock()
			task.spawn(persist, p, entry)
		elseif os.clock() - entry.lastSave > AUTOSAVE_S then
			entry.lastSave = os.clock()
			if entry.sess.s.dirty then
				task.spawn(persist, p, entry)
			end
		end
	end
end)
