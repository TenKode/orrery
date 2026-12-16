--!nocheck
-- Archive access: lookup, search and redaction. Redacted words are removed here, on the
-- server, so text above the reader's clearance never reaches the client.

local Util = require(script.Parent.Util)
local Data = require(script.Parent.Data)
local Ciphers = require(script.Parent.Ciphers)

local Archive = {}

local function stampZ(ms: number): string
	return Util.stamp(ms) .. " Z"
end

function Archive.incidentDocument(inc)
	local lines = {}
	for _, l in ipairs(inc.lines) do
		table.insert(lines, "> " .. l)
	end
	return {
		id = inc.id,
		title = inc.title,
		type = "incident",
		dept = "AXIOM",
		clearance = inc.clearance,
		date = Util.isoDate(inc.opened),
		caveat = "AXIOM // AUTOMATIC",
		refs = {},
		body = "Filed by axiomd from the event timeline. Times are ORRERY-1 master clock, Z.\n\n"
			.. table.concat(lines, "\n")
			.. "\n\nOutcome: "
			.. inc.outcome
			.. "\n\nOpened "
			.. Util.hms(inc.opened)
			.. " Z, closed "
			.. Util.hms(inc.closed)
			.. " Z.",
	}
end

function Archive.interceptDocument(ic)
	local how = ic.encoding == "plain" and "Recovered as plain text."
		or ("Recovered text is encoded (" .. string.upper(ic.encoding) .. "). It is reproduced as received; FOUNDRY has not been asked to decode it.")
	return {
		id = ic.id,
		title = "Intercept, " .. ic.station .. ", " .. ic.freq .. " MHz",
		type = "intercept",
		dept = "SIGHT",
		clearance = 1,
		date = Util.isoDate(ic.time),
		caveat = "SIGHT // RAW",
		refs = {},
		body = "Received at " .. ic.station .. " on " .. ic.freq .. " MHz at " .. Util.hms(ic.time) .. " Z and filed by sightrecv. " .. how .. "\n\n> " .. ic.text,
	}
end

-- The case number of the operator's own file: their cohort, in 1983.
function Archive.selfCase(operator: string): string
	local cohort = string.match(operator, "^OQC%-%u%u%-(%d%d%d)%-%d%d$") or "000"
	return "PER-1983-0" .. cohort
end

local function flagValue(flags, prefix)
	for _, f in ipairs(flags) do
		if Util.startsWith(f, prefix) then
			return string.sub(f, #prefix + 1)
		end
	end
	return nil
end

function Archive.selfDocuments(operator: string, firstContact: number, flags)
	local sent = flagValue(flags, "lacuna:msg:")
	local at = flagValue(flags, "lacuna:at:")
	local sentAt = at and tonumber(at) or nil
	local tail = ""
	if sent then
		tail = "\n\n"
			.. stampZ(sentAt or firstContact)
			.. ': precursor sent from T-11 through LACUNA. Text: "'
			.. sent
			.. '". Register PRC-1986-0007 matched. The oldest lacuna is closed.'
	end
	return {
		{
			id = "LED-2026-0001",
			title = "Convergence: the computed instant",
			type = "register",
			dept = "LEDGER",
			clearance = 4,
			date = "2026-01-02",
			caveat = "ORCON",
			refs = { "LED-2025-0912", "DIR-2026-0009" },
			body = "The interval series, recomputed from the raw register by three independent methods, converges on one instant:\n\n> "
				.. stampZ(firstContact)
				.. "\n\nUncertainty: under one second. The instant has been lodged with the Directorate and, at the Director's request, with the enrolment system for terminal T-11.\n\nLEDGER notes that the enrolment system accepted it as a first-connection time, as though it were expecting one.",
		},
		{
			id = Archive.selfCase(operator),
			title = "Personnel dossier: " .. operator,
			type = "dossier",
			dept = "DIRECTORATE",
			clearance = 5,
			date = "1983-10-14",
			caveat = "UMBRA",
			refs = { "DIR-1983-0000", "PER-1983-0011", "LED-2026-0001" },
			body = "Operator number "
				.. operator
				.. ", reserved 14 October 1983 at 02:51:06, by the installation script delivered with ORRERY-1. The check digits were valid before the numbering scheme existed.\n\nTerminal: T-11. Clearance on enrolment: CINDER. First connection: "
				.. stampZ(firstContact)
				.. ", which is the convergence instant computed by LEDGER to within a second.\n\nCorrespondence: the account warden has written to this operator since the first session. Its letters are dated 11.04 seconds after they are delivered. It signs with this operator's number.\n\nAssessment: read everything, in order. Was not told."
				.. tail,
		},
	}
end

-- Every document this operator's archive holds: authored, their own, and what the world filed.
function Archive.all(s)
	local docs = table.clone(Data.documents)
	for _, d in ipairs(Archive.selfDocuments(s.operator, s.firstContact, s.flags)) do
		table.insert(docs, d)
	end
	for _, inc in ipairs(s.world.incidents) do
		table.insert(docs, Archive.incidentDocument(inc))
	end
	for _, ic in ipairs(s.world.intercepts) do
		table.insert(docs, Archive.interceptDocument(ic))
	end
	return docs
end

function Archive.get(id: string, s)
	local key = string.upper(id)
	local d = Data.docById[key]
	if d then
		return d
	end
	for _, doc in ipairs(Archive.selfDocuments(s.operator, s.firstContact, s.flags)) do
		if doc.id == key then
			return doc
		end
	end
	for _, inc in ipairs(s.world.incidents) do
		if inc.id == key then
			return Archive.incidentDocument(inc)
		end
	end
	for _, ic in ipairs(s.world.intercepts) do
		if ic.id == key then
			return Archive.interceptDocument(ic)
		end
	end
	return nil
end

-- The clearance a document is read at: the reader's own, or the document's when LEDGER released it.
function Archive.readLevel(doc, clearance: number, flagSet): number
	if doc.clearance > clearance and flagSet["unsealed:" .. doc.id] then
		return doc.clearance
	end
	return clearance
end

-- One line with [[n:words]] and [[x:n]] marks resolved for a clearance.
function Archive.resolveLine(line: string, clearance: number): string
	return (string.gsub(line, "%[%[([1-5x]):([^%]]*)%]%]", function(lvl, inner)
		if lvl == "x" then
			return string.rep("█", math.max(3, tonumber(inner) or 8))
		end
		if clearance >= tonumber(lvl) then
			return inner
		end
		return string.rep("█", math.max(3, Util.len(inner)))
	end))
end

function Archive.enciphered(doc, flagSet): boolean
	return doc.cipher ~= nil and not flagSet["solved:" .. doc.cipher]
end

-- Body as printable paragraphs (quote lines prefixed), or nil when it may not be opened.
function Archive.render(doc, clearance: number, flagSet): { string }?
	if doc.clearance > clearance then
		return nil
	end
	if Archive.enciphered(doc, flagSet) then
		local p = Data.puzzleById(doc.cipher)
		local cipher = (p and p.kind == "vigenere") and Ciphers.vigenere(p.plain, p.key) or ""
		return { "Enciphered on file by " .. doc.dept .. ". Read it with: decrypt " .. doc.id, "  > " .. cipher }
	end
	local out = {}
	local body = string.gsub(doc.body, "\n[ \t]*\n", "\0")
	for _, block in ipairs(Util.split(body, "\0")) do
		local lines = Util.split(block, "\n")
		local allQuote = true
		for _, l in ipairs(lines) do
			if not Util.startsWith(l, "> ") then
				allQuote = false
				break
			end
		end
		if allQuote then
			for _, l in ipairs(lines) do
				table.insert(out, "  > " .. Archive.resolveLine(string.sub(l, 3), clearance))
			end
		else
			table.insert(out, Archive.resolveLine(table.concat(lines, " "), clearance))
		end
	end
	return out
end

local function excerptAt(text: string, at: number): string
	local start = math.max(1, at - 40)
	if start > 1 then
		local space = string.find(text, " ", start, true)
		if space and space < at then
			start = space + 1
		end
	end
	-- Same span as the web build: 40 before, 80 from the match (its end index is exclusive).
	local finish = math.min(#text, at + 79)
	local piece = Util.trim(string.sub(text, start, finish))
	-- Do not leave a broken UTF-8 sequence at either end.
	while #piece > 0 and not utf8.len(piece) do
		piece = string.sub(piece, 1, -2)
	end
	return (start > 1 and "…" or "") .. piece .. (finish < #text and "…" or "")
end

-- Search case numbers, titles, departments and readable text. Sealed material matches on its header only.
function Archive.search(query: string, s)
	local terms = Util.words(string.lower(query))
	local hits = {}
	for _, doc in ipairs(Archive.all(s)) do
		local level = Archive.readLevel(doc, s.clearance, s.flagSet)
		local readable = doc.clearance <= level
		local header = string.lower(doc.id .. " " .. doc.title .. " " .. doc.dept .. " " .. doc.type .. " " .. doc.date)
		local body = readable and table.concat(Archive.render(doc, level, s.flagSet) or {}, " ") or ""
		local lower = string.lower(body)
		local score, first, ok = 0, nil, true
		for _, t in ipairs(terms) do
			local inHead = string.find(header, t, 1, true) ~= nil
			local at = string.find(lower, t, 1, true)
			if not inHead and not at then
				ok = false
				break
			end
			score += inHead and 3 or 1
			if at and (not first or at < first) then
				first = at
			end
		end
		if ok then
			table.insert(hits, { doc = doc, readable = readable, excerpt = first and excerptAt(body, first) or nil, score = score })
		end
	end
	table.sort(hits, function(a, b)
		if a.score ~= b.score then
			return a.score > b.score
		end
		if a.doc.date ~= b.doc.date then
			return a.doc.date < b.doc.date
		end
		return a.doc.id < b.doc.id
	end)
	return hits
end

return Archive
