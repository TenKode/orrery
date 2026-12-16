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

-- Returns (data or nil, available: boolean).
function Persistence.load(userId: number)
	if not store then
		return nil, false
	end
	local ok, result = retry(function()
		return store:GetAsync(keyFor(userId))
	end)
	if not ok then
		warn("[ORRERY] load failed for " .. userId .. ": " .. tostring(result))
		return nil, false
	end
	return sanitize(result), true
end

function Persistence.save(userId: number, record, history, lastSeen: number): boolean
	if not store then
		return false
	end
	local trimmed = {}
	for i = math.max(1, #history - 49), #history do
		table.insert(trimmed, history[i])
	end
	local payload = { v = FORMAT, record = record, history = trimmed, lastSeen = lastSeen }
	local ok, result = retry(function()
		return store:SetAsync(keyFor(userId), payload, { userId })
	end)
	if not ok then
		warn("[ORRERY] save failed for " .. userId .. ": " .. tostring(result))
	end
	return ok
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
