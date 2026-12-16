--!nocheck
-- The operator record (the web build's NVRAM), kept in a DataStore keyed by UserId.
-- Reads and writes retry with backoff. When DataStores are unavailable (a Studio place
-- without API access, an outage) the session runs from memory and says so.

local DataStoreService = game:GetService("DataStoreService")
local Util = require(script.Parent.Util)

local Persistence = {}

local STORE_NAME = "OrreryNVRAM_v1"
local FORMAT = 1
local store = nil
local okStore, err = pcall(function()
	store = DataStoreService:GetDataStore(STORE_NAME)
end)
if not okStore then
	warn("[ORRERY] DataStore unavailable: " .. tostring(err))
end

local function keyFor(userId: number): string
	return "operator_" .. tostring(userId)
end

local function retry(fn)
	local delay = 1
	local lastErr
	for _ = 1, 4 do
		local ok, result = pcall(fn)
		if ok then
			return true, result
		end
		lastErr = result
		task.wait(delay)
		delay *= 2
	end
	return false, lastErr
end

-- Validates a stored record field by field; anything damaged is dropped rather than trusted.
local function sanitize(data)
	if type(data) ~= "table" or data.v ~= FORMAT or type(data.record) ~= "table" then
		return nil
	end
	local r = data.record
	if type(r.operator) ~= "string" or type(r.seed) ~= "number" or type(r.firstContact) ~= "number" then
		return nil
	end
	local flags = {}
	if type(r.flags) == "table" then
		for _, f in ipairs(r.flags) do
			if type(f) == "string" and #f <= 700 and Util.cleanText(f, 700) == f then
				table.insert(flags, f)
			end
		end
	end
	local history = {}
	if type(data.history) == "table" then
		for _, h in ipairs(data.history) do
			if type(h) == "string" and #history < 200 then
				table.insert(history, Util.cleanText(h, 512))
			end
		end
	end
	return {
		record = {
			operator = r.operator,
			seed = r.seed,
			session = type(r.session) == "number" and r.session or 0,
			firstContact = r.firstContact,
			clearance = (type(r.clearance) == "number" and r.clearance >= 1 and r.clearance <= 5) and math.floor(r.clearance) or 1,
			flags = flags,
		},
		history = history,
		lastSeen = type(data.lastSeen) == "number" and data.lastSeen or nil,
	}
end

-- A light session lock, so a quick rejoin on another server never loads a record the old
-- server is still writing, and a stale server never overwrites a newer one. The lock is the
-- record's own `owner`/`open`/`at` fields, written through UpdateAsync.
local LOCK_S = 90 -- a held lock older than this is treated as abandoned (autosave refreshes it every 30 s)
local CLAIM_TRIES = 4
local CLAIM_WAIT = 2.5

local function jobId(): string
	local ok, id = pcall(function()
		return game.JobId
	end)
	return ok and id or ""
end

local function heldElsewhere(old, me: string): boolean
	return type(old) == "table"
		and old.open == true
		and type(old.owner) == "string"
		and old.owner ~= me
		and type(old.at) == "number"
		and os.time() - old.at < LOCK_S
end

-- Returns (data or nil, available: boolean).
function Persistence.load(userId: number)
	if not store then
		return nil, false
	end
	local me = jobId()
	for attempt = 1, CLAIM_TRIES do
		local blocked = false
		local ok, result = retry(function()
			return store:UpdateAsync(keyFor(userId), function(old)
				blocked = false
				if old == nil then
					return nil -- nothing stored yet: nothing to claim
				end
				if heldElsewhere(old, me) and attempt < CLAIM_TRIES then
					blocked = true
					return nil
				end
				old.owner = me
				old.open = true
				old.at = os.time()
				return old
			end)
		end)
		if not ok then
			warn("[ORRERY] load failed for " .. userId .. ": " .. tostring(result))
			return nil, false
		end
		if not blocked then
			return sanitize(result), true
		end
		task.wait(CLAIM_WAIT)
	end
	return nil, false
end

-- release: the player has left (or the server is closing), so the lock is let go.
function Persistence.save(userId: number, record, history, lastSeen: number, release: boolean?): boolean
	if not store then
		return false
	end
	local trimmed = {}
	for i = math.max(1, #history - 49), #history do
		table.insert(trimmed, history[i])
	end
	local me = jobId()
	local payload = { v = FORMAT, record = record, history = trimmed, lastSeen = lastSeen, owner = me, open = not release, at = os.time() }
	local refused = false
	local ok, result = retry(function()
		return store:UpdateAsync(keyFor(userId), function(old)
			refused = false
			if heldElsewhere(old, me) then
				-- Another server took this operator over: its copy is the newer one.
				refused = true
				return nil
			end
			return payload, { userId }
		end)
	end)
	if not ok then
		warn("[ORRERY] save failed for " .. userId .. ": " .. tostring(result))
		return false
	end
	if refused then
		warn("[ORRERY] save skipped for " .. userId .. ": the record is open on another server")
		return false
	end
	return true
end

function Persistence.erase(userId: number): boolean
	if not store then
		return false
	end
	local ok = retry(function()
		return store:RemoveAsync(keyFor(userId))
	end)
	return ok
end

return Persistence
