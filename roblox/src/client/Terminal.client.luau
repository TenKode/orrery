--!nocheck
-- ORRERY client: a full-screen terminal. It draws what the server sends and sends what the
-- player types. Nothing here knows the story; sealed text never reaches this script.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserInputService = game:GetService("UserInputService")
local StarterGui = game:GetService("StarterGui")
local TextService = game:GetService("TextService")
local RunService = game:GetService("RunService")

local player = Players.LocalPlayer
local remotes = ReplicatedStorage:WaitForChild("OrreryRemotes")
local Hello = remotes:WaitForChild("Hello")
local Command = remotes:WaitForChild("Command")
local Complete = remotes:WaitForChild("Complete")
local Lacuna = remotes:WaitForChild("Lacuna")
local Push = remotes:WaitForChild("Push")

-- The terminal is the whole game: hide the default chrome.
task.spawn(function()
	for _ = 1, 10 do
		local ok = pcall(function()
			StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.All, false)
		end)
		if ok then
			break
		end
		task.wait(0.5)
	end
end)

-- ---------------------------------------------------------------- look

local FONT = Enum.Font.Code
local TEXT_SIZE = UserInputService.TouchEnabled and not UserInputService.KeyboardEnabled and 13 or 17
local MAX_LINES = 1000

local COLORS = {
	background = Color3.fromRGB(6, 10, 8),
	lockdown = Color3.fromRGB(34, 6, 6),
	normal = Color3.fromRGB(176, 214, 180),
	dim = Color3.fromRGB(110, 140, 116),
	hi = Color3.fromRGB(222, 255, 226),
	warn = Color3.fromRGB(240, 190, 90),
	crit = Color3.fromRGB(255, 92, 80),
	bar = Color3.fromRGB(14, 24, 18),
}

local gui = Instance.new("ScreenGui")
gui.Name = "OrreryTerminal"
gui.ResetOnSpawn = false
gui.IgnoreGuiInset = true
gui.DisplayOrder = 10
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling

local root = Instance.new("Frame")
root.Name = "Root"
root.Size = UDim2.fromScale(1, 1)
root.BackgroundColor3 = COLORS.background
root.BorderSizePixel = 0
root.Parent = gui

local statusBar = Instance.new("TextLabel")
statusBar.Name = "Status"
statusBar.Size = UDim2.new(1, 0, 0, TEXT_SIZE + 10)
statusBar.BackgroundColor3 = COLORS.bar
statusBar.BorderSizePixel = 0
statusBar.Font = FONT
statusBar.TextSize = TEXT_SIZE - 1
statusBar.TextColor3 = COLORS.dim
statusBar.TextXAlignment = Enum.TextXAlignment.Left
statusBar.TextTruncate = Enum.TextTruncate.AtEnd
statusBar.Text = "  ORRERY/K   establishing link..."
statusBar.Parent = root

local touch = UserInputService.TouchEnabled
-- Phones and tablets with no keyboard: the on-screen keyboard is opened only when asked for.
local touchOnly = touch and not UserInputService.KeyboardEnabled
local MAX_INPUT = 512 -- the server cuts at the same length
local MAX_LABEL = 3000 -- longer lines are split so no single label gets huge
local keysHeight = touch and 40 or 0
local inputHeight = TEXT_SIZE + 12

local scroll = Instance.new("ScrollingFrame")
scroll.Name = "Output"
scroll.Position = UDim2.new(0, 8, 0, TEXT_SIZE + 14)
scroll.Size = UDim2.new(1, -16, 1, -(TEXT_SIZE + 14) - inputHeight - keysHeight - 6)
scroll.BackgroundTransparency = 1
scroll.BorderSizePixel = 0
scroll.ScrollBarThickness = 6
scroll.ScrollBarImageColor3 = COLORS.dim
scroll.AutomaticCanvasSize = Enum.AutomaticSize.Y
scroll.CanvasSize = UDim2.new()
scroll.ScrollingDirection = Enum.ScrollingDirection.Y
scroll.Parent = root

local layout = Instance.new("UIListLayout")
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = scroll

local inputRow = Instance.new("Frame")
inputRow.Name = "Input"
inputRow.Position = UDim2.new(0, 8, 1, -inputHeight - keysHeight - 4)
inputRow.Size = UDim2.new(1, -16, 0, inputHeight)
inputRow.BackgroundTransparency = 1
inputRow.Parent = root

local promptLabel = Instance.new("TextLabel")
promptLabel.Name = "Prompt"
promptLabel.BackgroundTransparency = 1
promptLabel.Font = FONT
promptLabel.TextSize = TEXT_SIZE
promptLabel.TextColor3 = COLORS.hi
promptLabel.TextXAlignment = Enum.TextXAlignment.Left
promptLabel.AutomaticSize = Enum.AutomaticSize.X
promptLabel.Size = UDim2.new(0, 0, 1, 0)
promptLabel.Text = "$ "
promptLabel.Parent = inputRow

local box = Instance.new("TextBox")
box.Name = "Line"
box.BackgroundTransparency = 1
box.Font = FONT
box.TextSize = TEXT_SIZE
box.TextColor3 = COLORS.hi
box.PlaceholderColor3 = COLORS.dim
box.PlaceholderText = ""
box.TextXAlignment = Enum.TextXAlignment.Left
box.ClearTextOnFocus = false
box.TextTruncate = Enum.TextTruncate.None
box.ClipsDescendants = true
box.Text = ""
box.Parent = inputRow

local function layoutInput()
	local w = promptLabel.AbsoluteSize.X + 8
	box.Position = UDim2.new(0, w, 0, 0)
	box.Size = UDim2.new(1, -w, 1, 0)
end
promptLabel:GetPropertyChangedSignal("AbsoluteSize"):Connect(layoutInput)

gui.Parent = player:WaitForChild("PlayerGui")
layoutInput()

-- ---------------------------------------------------------------- output

local order = 0
local lineCount = 0

local cachedWidth = nil
local function charWidth(): number
	if not cachedWidth then
		local ok, size = pcall(function()
			return TextService:GetTextSize(string.rep("M", 20), TEXT_SIZE, FONT, Vector2.new(10000, 100))
		end)
		cachedWidth = ok and size.X > 0 and size.X / 20 or TEXT_SIZE * 0.6
	end
	return cachedWidth
end

local function columns(): number
	return math.max(40, math.floor((scroll.AbsoluteSize.X - 12) / charWidth()))
end

local follow = true
local labels = {} -- oldest first
local first = 1
local last = 0

local function atBottom(): boolean
	return scroll.CanvasPosition.Y >= scroll.AbsoluteCanvasSize.Y - scroll.AbsoluteWindowSize.Y - 40
end

local function scrollToBottom()
	scroll.CanvasPosition = Vector2.new(0, math.max(0, scroll.AbsoluteCanvasSize.Y - scroll.AbsoluteWindowSize.Y))
end

-- The canvas grows a frame after text is added; keep pinned to the bottom unless the player scrolled up.
scroll:GetPropertyChangedSignal("AbsoluteCanvasSize"):Connect(function()
	if follow then
		scrollToBottom()
	end
end)
scroll:GetPropertyChangedSignal("CanvasPosition"):Connect(function()
	follow = atBottom()
end)

local addLine
addLine = function(text: string, tone: string?)
	if #text > MAX_LABEL then
		-- Split on a UTF-8 boundary: step back over continuation bytes.
		local cut = MAX_LABEL
		while cut > 1 and bit32.band(string.byte(text, cut + 1) or 0, 0xC0) == 0x80 do
			cut -= 1
		end
		addLine(string.sub(text, 1, cut), tone)
		addLine(string.sub(text, cut + 1), tone)
		return
	end
	order += 1
	local label = Instance.new("TextLabel")
	label.Name = "L" .. order
	label.LayoutOrder = order
	label.BackgroundTransparency = 1
	label.Font = FONT
	label.TextSize = TEXT_SIZE
	label.TextColor3 = COLORS[tone or "normal"] or COLORS.normal
	label.TextXAlignment = Enum.TextXAlignment.Left
	label.TextYAlignment = Enum.TextYAlignment.Top
	label.TextWrapped = true
	label.RichText = false
	label.Size = UDim2.new(1, -8, 0, 0)
	label.AutomaticSize = Enum.AutomaticSize.Y
	label.Text = text == "" and " " or text
	label.Parent = scroll
	last += 1
	labels[last] = label
	lineCount += 1
	while lineCount > MAX_LINES do
		local oldest = labels[first]
		labels[first] = nil
		first += 1
		lineCount -= 1
		if oldest then
			oldest:Destroy()
		end
	end
end

-- keepView: output the player did not ask for (notices) leaves a scrolled-up view where it is.
local function show(lines, keepView: boolean?)
	if type(lines) ~= "table" then
		return
	end
	for _, l in ipairs(lines) do
		if type(l) == "table" then
			addLine(tostring(l.text or ""), type(l.tone) == "string" and l.tone or nil)
		end
	end
	if not keepView then
		-- New output from the player's own command always brings the view down.
		follow = true
	end
	if follow then
		scrollToBottom()
	end
end

-- Plays a boot sequence in time (lines carry `at`, ms from the start). Any key or click skips.
local skipBoot = false
local booting = false
local function playBoot(lines)
	booting = true
	skipBoot = false
	local start = os.clock()
	for _, l in ipairs(lines or {}) do
		if not skipBoot and l.at then
			local due = start + l.at / 1000
			while os.clock() < due and not skipBoot do
				task.wait()
			end
		end
		addLine(tostring(l.text or ""), l.tone)
		follow = true
		scrollToBottom()
	end
	booting = false
end

-- Notices that arrive during the boot sequence wait for it to finish.
local heldPushes = {}
local function flushPushes()
	local held = heldPushes
	heldPushes = {}
	for _, lines in ipairs(held) do
		show(lines, true)
	end
end

local function clearScreen()
	for i = first, last do
		if labels[i] then
			labels[i]:Destroy()
		end
	end
	labels = {}
	first = 1
	last = 0
	lineCount = 0
	follow = true
end

-- ---------------------------------------------------------------- status bar

local lastStatus = nil

local function pad2(n)
	return string.format("%02d", n)
end

local function renderStatus()
	local st = lastStatus
	if not st then
		return
	end
	local secs = math.floor(st.time / 1000)
	local clock = pad2((secs // 3600) % 24) .. ":" .. pad2((secs // 60) % 60) .. ":" .. pad2(secs % 60) .. " Z"
	local parts = {
		"ORRERY/K",
		st.operator,
		"C" .. st.clearance .. " " .. st.clearanceName,
		string.format("INT %.2f%%", st.integrity),
		string.format("LOAD %d%%", math.floor(st.load + 0.5)),
	}
	if st.unread > 0 then
		table.insert(parts, "MSG " .. st.unread)
	end
	if st.review then
		table.insert(parts, "REVIEW")
	end
	if st.lockdown then
		table.insert(parts, "LOCKDOWN")
	elseif st.alert then
		table.insert(parts, "ALR")
	end
	table.insert(parts, clock)
	statusBar.Text = "  " .. table.concat(parts, "   ")
	statusBar.TextColor3 = st.lockdown and COLORS.crit or st.alert and COLORS.warn or COLORS.dim
	root.BackgroundColor3 = st.lockdown and COLORS.lockdown or COLORS.background
	promptLabel.Text = st.prompt or promptLabel.Text
end

local function setStatus(st)
	if st then
		st.receivedAt = os.clock()
		lastStatus = st
		renderStatus()
	end
end

-- The clock keeps running between server pushes.
task.spawn(function()
	while true do
		task.wait(1)
		if lastStatus then
			lastStatus.time += 1000
			renderStatus()
		end
	end
end)

-- ---------------------------------------------------------------- history and input

local history = {}
local histIndex = nil
local busy = false

local function focus(force: boolean?)
	-- On a phone, grabbing focus opens the keyboard over half the screen: only do it when asked.
	if touchOnly and not force then
		return
	end
	task.defer(function()
		if not box:IsFocused() and gui.Enabled then
			box:CaptureFocus()
		end
	end)
end

local lacunaOpen = false
local openLacuna -- forward

local function runLine(line: string)
	if busy or booting then
		return
	end
	busy = true
	show({ { text = promptLabel.Text .. " " .. line, tone = "dim" } })
	if line ~= "" and history[#history] ~= line then
		table.insert(history, line)
	end
	histIndex = nil
	local ok, r = pcall(function()
		return Command:InvokeServer(line, columns())
	end)
	busy = false
	if not ok or not r then
		show({ { text = "lnk0: no response from ORRERY-1", tone = "warn" } })
		return
	end
	for _, e in ipairs(r.effects or {}) do
		if e.type == "clear" then
			clearScreen()
		end
	end
	show(r.lines)
	setStatus(r.status)
	for _, e in ipairs(r.effects or {}) do
		if e.type == "reboot" or e.type == "purge" then
			task.wait(0.6)
			clearScreen()
			if e.greeting then
				history = table.clone(e.greeting.history or {})
				setStatus(e.greeting.status)
				playBoot(e.greeting.lines)
				flushPushes()
			end
		elseif e.type == "lacuna" then
			openLacuna(e)
		end
	end
end

box.FocusLost:Connect(function(enter)
	if enter and not lacunaOpen then
		local line = box.Text
		box.Text = ""
		runLine(line)
		if not lacunaOpen then
			-- After Enter the line is ready for the next command, on every device.
			focus(true)
		end
	elseif not lacunaOpen then
		focus()
	end
end)

local function recall(delta: number)
	if #history == 0 then
		return
	end
	if histIndex == nil then
		histIndex = delta < 0 and #history or nil
	else
		histIndex += delta
	end
	if histIndex == nil or histIndex > #history then
		histIndex = nil
		box.Text = ""
	else
		histIndex = math.clamp(histIndex, 1, #history)
		box.Text = history[histIndex]
	end
	box.CursorPosition = #box.Text + 1
end

local completing = false
local function completeLine()
	if completing then
		return
	end
	completing = true
	local text = string.gsub(box.Text, "\t", "")
	local ok, r = pcall(function()
		return Complete:InvokeServer(text)
	end)
	completing = false
	if ok and r then
		if r.options and #r.options > 0 then
			show({ { text = promptLabel.Text .. " " .. text, tone = "dim" }, { text = table.concat(r.options, "  "), tone = "normal" } })
		end
		box.Text = r.input or text
	else
		box.Text = text
	end
	box.CursorPosition = #box.Text + 1
end

-- Tab arrives as a character in the TextBox on some platforms; treat it as completion.
box:GetPropertyChangedSignal("Text"):Connect(function()
	local t = box.Text
	if #t > MAX_INPUT then
		box.Text = string.sub(t, 1, MAX_INPUT)
		return
	end
	-- Pasted text can carry newlines; a terminal line has none.
	if string.find(t, "[\r\n]") then
		box.Text = string.gsub(t, "[\r\n]+", " ")
		return
	end
	if string.find(t, "\t", 1, true) then
		completeLine()
	end
end)

UserInputService.InputBegan:Connect(function(input)
	if booting then
		skipBoot = true
	end
	if lacunaOpen or input.UserInputType ~= Enum.UserInputType.Keyboard then
		return
	end
	local ctrl = UserInputService:IsKeyDown(Enum.KeyCode.LeftControl) or UserInputService:IsKeyDown(Enum.KeyCode.RightControl)
	if input.KeyCode == Enum.KeyCode.Up then
		recall(-1)
	elseif input.KeyCode == Enum.KeyCode.Down then
		recall(1)
	elseif input.KeyCode == Enum.KeyCode.Tab then
		completeLine()
	elseif ctrl and input.KeyCode == Enum.KeyCode.L then
		clearScreen()
		task.defer(function()
			box.Text = string.gsub(box.Text, "[lL]$", "")
		end)
	elseif ctrl and input.KeyCode == Enum.KeyCode.U then
		task.defer(function()
			box.Text = ""
		end)
	elseif ctrl and input.KeyCode == Enum.KeyCode.C then
		show({ { text = promptLabel.Text .. " " .. box.Text .. "^C", tone = "dim" } })
		task.defer(function()
			box.Text = ""
		end)
	end
	if not box:IsFocused() then
		focus()
	end
end)

-- A click anywhere, or a tap that is not a scroll, puts the cursor back on the command line.
local tapStart = nil
UserInputService.InputBegan:Connect(function(input)
	if input.UserInputType == Enum.UserInputType.Touch then
		tapStart = input.Position
	end
end)
UserInputService.InputEnded:Connect(function(input)
	if lacunaOpen or booting then
		return
	end
	if input.UserInputType == Enum.UserInputType.MouseButton1 then
		focus()
	elseif input.UserInputType == Enum.UserInputType.Touch and tapStart then
		if (input.Position - tapStart).Magnitude < 12 then
			focus(true)
		end
		tapStart = nil
	end
end)

-- Keep the command line above the on-screen keyboard.
local function avoidKeyboard()
	local ok, visible, pos = pcall(function()
		return UserInputService.OnScreenKeyboardVisible, UserInputService.OnScreenKeyboardPosition
	end)
	local lift = 0
	if ok and visible and pos and pos.Y > 0 then
		lift = math.max(0, root.AbsoluteSize.Y - pos.Y - keysHeight)
	end
	inputRow.Position = UDim2.new(0, 8, 1, -inputHeight - keysHeight - 4 - lift)
	scroll.Size = UDim2.new(1, -16, 1, -(TEXT_SIZE + 14) - inputHeight - keysHeight - 6 - lift)
	if follow then
		task.defer(scrollToBottom)
	end
end
pcall(function()
	UserInputService:GetPropertyChangedSignal("OnScreenKeyboardVisible"):Connect(avoidKeyboard)
	UserInputService:GetPropertyChangedSignal("OnScreenKeyboardPosition"):Connect(avoidKeyboard)
end)
scroll:GetPropertyChangedSignal("AbsoluteSize"):Connect(function()
	cachedWidth = nil
	if follow then
		scrollToBottom()
	end
end)

-- Touch keys: history, completion and enter, since phones have no arrow or Tab keys.
if touch then
	local keys = Instance.new("Frame")
	keys.Name = "Keys"
	keys.Position = UDim2.new(0, 8, 1, -keysHeight)
	keys.Size = UDim2.new(1, -16, 0, keysHeight - 4)
	keys.BackgroundTransparency = 1
	keys.Parent = root
	local row = Instance.new("UIListLayout")
	row.FillDirection = Enum.FillDirection.Horizontal
	row.Padding = UDim.new(0, 6)
	row.Parent = keys
	local function key(label, fn)
		local b = Instance.new("TextButton")
		b.Size = UDim2.new(1 / 6, -6, 1, 0)
		b.BackgroundColor3 = COLORS.bar
		b.BorderSizePixel = 0
		b.Font = FONT
		b.TextSize = TEXT_SIZE
		b.TextColor3 = COLORS.normal
		b.Text = label
		b.Parent = keys
		b.Activated:Connect(fn)
	end
	key("HIST ^", function()
		recall(-1)
	end)
	key("HIST v", function()
		recall(1)
	end)
	key("TAB", completeLine)
	key("CLEAR", clearScreen)
	key("RUN", function()
		local line = box.Text
		box.Text = ""
		runLine(line)
	end)
	key("KBD", function()
		focus(true)
	end)
end

-- ---------------------------------------------------------------- LACUNA

-- The whole screen goes to LACUNA: the master clock, the Second Clock 11.04 s ahead, and one line.
openLacuna = function(effect)
	lacunaOpen = true
	box:ReleaseFocus()
	local overlay = Instance.new("Frame")
	overlay.Name = "Lacuna"
	overlay.Size = UDim2.fromScale(1, 1)
	overlay.BackgroundColor3 = Color3.new(0, 0, 0)
	overlay.BorderSizePixel = 0
	overlay.ZIndex = 50
	overlay.Parent = gui

	local function label(y, size, color, text)
		local l = Instance.new("TextLabel")
		l.BackgroundTransparency = 1
		l.Position = UDim2.new(0, 0, y, 0)
		l.Size = UDim2.new(1, 0, 0, size + 8)
		l.Font = FONT
		l.TextSize = size
		l.TextColor3 = color
		l.Text = text
		l.TextWrapped = true
		l.ZIndex = 51
		l.Parent = overlay
		return l
	end

	local master = label(0.22, TEXT_SIZE + 4, COLORS.dim, "")
	local second = label(0.29, TEXT_SIZE + 4, COLORS.crit, "")
	local message = label(0.42, TEXT_SIZE, COLORS.normal, "")
	local lead = 11.04
	local closing = false

	local function clocks()
		local t = (lastStatus and lastStatus.time or 0) / 1000 + (os.clock() - (lastStatus and lastStatus.receivedAt or os.clock()))
		local function fmt(x)
			local s = math.floor(x)
			return pad2((s // 3600) % 24) .. ":" .. pad2((s // 60) % 60) .. ":" .. pad2(s % 60) .. string.format(".%02d", math.floor((x % 1) * 100))
		end
		master.Text = "MASTER  " .. fmt(t) .. " Z"
		second.Text = "SECOND  " .. fmt(t + lead) .. " Z" .. (lead > 0.005 and string.format("   (+%.3f s)", lead) or "   (in step)")
	end
	local conn = RunService.RenderStepped:Connect(clocks)

	local entry = Instance.new("TextBox")
	entry.Position = UDim2.new(0.15, 0, 0.55, 0)
	entry.Size = UDim2.new(0.7, 0, 0, TEXT_SIZE + 14)
	entry.BackgroundColor3 = Color3.fromRGB(10, 10, 10)
	entry.BorderSizePixel = 0
	entry.Font = FONT
	entry.TextSize = TEXT_SIZE + 2
	entry.TextColor3 = COLORS.hi
	entry.PlaceholderColor3 = COLORS.dim
	entry.PlaceholderText = "one line. it can be sent once."
	entry.ClearTextOnFocus = false
	entry.Text = ""
	entry.ZIndex = 51
	entry.Parent = overlay

	local back = Instance.new("TextButton")
	back.Position = UDim2.new(0.5, -80, 0.8, 0)
	back.Size = UDim2.new(0, 160, 0, TEXT_SIZE + 14)
	back.BackgroundColor3 = COLORS.bar
	back.BorderSizePixel = 0
	back.Font = FONT
	back.TextSize = TEXT_SIZE
	back.TextColor3 = COLORS.dim
	back.Text = "return to T-11"
	back.ZIndex = 51
	back.Parent = overlay

	local escape
	local function close()
		if closing then
			return
		end
		closing = true
		conn:Disconnect()
		if escape then
			escape:Disconnect()
		end
		overlay:Destroy()
		pcall(function()
			Lacuna:InvokeServer("close")
		end)
		lacunaOpen = false
		focus()
	end
	back.Activated:Connect(close)
	escape = UserInputService.InputBegan:Connect(function(input)
		if input.KeyCode == Enum.KeyCode.Escape then
			close()
		end
	end)

	if effect.sent then
		entry.Visible = false
		lead = 0
		message.Text = "sent. KV heard it on 1986-02-11 at 02:51:06:\n\n" .. effect.sent
		return
	end
	message.Text = "LACUNA. what you type here is what Station KV heard in 1986."
	task.defer(function()
		entry:CaptureFocus()
	end)
	entry.FocusLost:Connect(function(enter)
		if not enter or closing or entry.Text == "" then
			return
		end
		local text = entry.Text
		entry.TextEditable = false
		local ok, r = pcall(function()
			return Lacuna:InvokeServer("send", text)
		end)
		if ok and r and r.ok then
			entry.Visible = false
			message.Text = "received 1986-02-11 02:51:06 Z:\n\n" .. r.text .. "\n\nthe oldest lacuna is closed."
			-- The Second Clock falls back into step.
			task.spawn(function()
				while lead > 0.001 and not closing do
					lead = math.max(0, lead - 0.12)
					task.wait(0.03)
				end
				lead = 0
			end)
		else
			entry.TextEditable = true
			message.Text = "the channel did not take it. try again, or return."
		end
	end)
end

-- ---------------------------------------------------------------- link

Push.OnClientEvent:Connect(function(msg)
	if type(msg) ~= "table" then
		return
	end
	if type(msg.lines) == "table" and #msg.lines > 0 then
		if booting then
			table.insert(heldPushes, msg.lines)
		else
			show(msg.lines, true)
		end
	end
	if type(msg.status) == "table" then
		setStatus(msg.status)
	end
end)

show({ { text = "T-11: dialling ORRERY-1 ...", tone = "dim" } })
local hello
for attempt = 1, 5 do
	local ok, r = pcall(function()
		return Hello:InvokeServer()
	end)
	if ok and r then
		hello = r
		break
	end
	task.wait(attempt)
end
if not hello then
	show({ { text = "lnk0: no carrier. rejoin to try again.", tone = "crit" } })
	return
end
history = table.clone(hello.history or {})
setStatus(hello.status)
show({ { text = "press any key to skip", tone = "dim" } })
playBoot(hello.lines)
flushPushes()
focus(true)
