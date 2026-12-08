--!strict
-- Client-side tweaks for the Evelina Road belt:
--   * "Buy" prompts on items the player can't afford are hidden locally, so the
--     nearest prompt on screen is always one the player can actually press E on
--     (items slide past, and without this the prompt flicks between the cheap
--     thing you want and the £18K parakeet next to it).
--
-- ProximityPrompt.Enabled set on the client only affects this client's view; the
-- server never sees the change, so a modified client gains nothing (the server
-- still checks the price in ConveyorService).

local Players = game:GetService("Players")

local BeltClient = {}

local player = Players.LocalPlayer

local function cash(): number
	local v = player:GetAttribute("Cash")
	return if typeof(v) == "number" then v else 0
end

local function refreshPrompt(prompt: ProximityPrompt)
	local model = prompt:FindFirstAncestorOfClass("Model")
	local price = model and model:GetAttribute("Price")
	if typeof(price) ~= "number" then
		return
	end
	prompt.Enabled = price <= cash()
end

local function refreshAll(belt: Folder)
	for _, d in belt:GetDescendants() do
		if d:IsA("ProximityPrompt") then
			refreshPrompt(d)
		end
	end
end

local function watch(belt: Folder)
	refreshAll(belt)
	belt.DescendantAdded:Connect(function(d)
		if d:IsA("ProximityPrompt") then
			-- the Price attribute is set before the model is parented, so it's readable here
			refreshPrompt(d)
		end
	end)
	player:GetAttributeChangedSignal("Cash"):Connect(function()
		refreshAll(belt)
	end)
end

function BeltClient.init()
	task.spawn(function()
		local belt = workspace:WaitForChild("Belt", 30)
		if belt and belt:IsA("Folder") then
			watch(belt)
		end
	end)
end

return BeltClient
