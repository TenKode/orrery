--!nocheck
-- Content loaded once, with the lookups the engine and shell use.

local Content = script.Parent.Content
local Documents = require(Content.Documents)
local Puzzles = require(Content.Puzzles)
local Clearance = require(Content.Clearance)
local Logs = require(Content.Logs)
local World = require(Content.World)
local Network = require(Content.Network)
local Filesystem = require(Content.Filesystem)

local Data = {
	documents = Documents,
	puzzles = Puzzles,
	requirements = Clearance.requirements,
	reviewTicks = Clearance.reviewTicks,
	logs = Logs,
	world = World,
	net = Network,
	filesystem = Filesystem,
}

Data.TICK_MS = 250
Data.CORE_COUNT = 16
Data.MEM_TOTAL_MIB = 65536
Data.MAX_CATCHUP_TICKS = (30 * 60 * 1000) // 250
Data.CLEARANCE_NAMES = { "CINDER", "ASH", "GRAPHITE", "OBSIDIAN", "UMBRA" }
Data.DEPARTMENTS = { "DIRECTORATE", "SIGHT", "LEDGER", "CHORUS", "FOUNDRY", "AXIOM" }

function Data.lvl(n: number): string
	return "C" .. n .. " " .. (Data.CLEARANCE_NAMES[n] or "?")
end

-- Documents by case number.
Data.docById = {}
for _, d in ipairs(Documents) do
	Data.docById[d.id] = d
end

function Data.puzzleById(id: string)
	for _, p in ipairs(Puzzles) do
		if p.id == id then
			return p
		end
	end
	return nil
end

-- Matches a path, a bare file name, or a case number.
function Data.puzzleForFile(file: string)
	local f = string.upper(file)
	for _, p in ipairs(Puzzles) do
		local pf = string.upper(p.file)
		if pf == f or string.sub(pf, -(#f + 1)) == "/" .. f or string.upper(p.id) == f then
			return p
		end
	end
	return nil
end

-- Topology: 1-based node and link indices.
local topo = {
	nodes = Network.nodes,
	links = Network.links,
	core = Network.core,
	adj = {},
	byId = {},
}
for _, n in ipairs(Network.nodes) do
	topo.adj[n.index] = {}
	topo.byId[n.id] = n.index
end
for _, l in ipairs(Network.links) do
	table.insert(topo.adj[l.a], l.index)
	table.insert(topo.adj[l.b], l.index)
end
Data.topo = topo

function Data.nodeIndex(id: string): number?
	return topo.byId[id]
end

Data.procDefs = Network.processes
Data.procDefIndex = {}
for i, p in ipairs(Network.processes) do
	Data.procDefIndex[p.name] = i
end

function Data.person(id: string)
	for _, p in ipairs(World.personnel) do
		if p.id == id then
			return p
		end
	end
	return nil
end

function Data.personName(id: string): string
	local p = Data.person(id)
	return p and p.name or id
end

return Data
