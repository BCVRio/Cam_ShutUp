--!strict
-- The Robux shop: a SHOP button above the music toggle that opens a panel with the cash
-- packs and the VIP pass. Purchases are prompted straight from the client with
-- MarketplaceService; the server grants them (MonetisationService).

local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared.Config)
local Format = require(Shared.Format)

local Sounds = require(script.Parent.Sounds)

local ShopClient = {}

local player = Players.LocalPlayer

local CREAM = Color3.fromRGB(245, 236, 214)
local GOLD = Color3.fromRGB(255, 200, 40)
local GREEN = Color3.fromRGB(34, 94, 52)
local DARK = Color3.fromRGB(30, 30, 35)

local gui: ScreenGui
local panel: Frame
local vipBuyLabel: TextLabel? = nil

type Card = {
	Title: string,
	Body: string,
	Price: () -> string,
	OnBuy: () -> (),
	IsVip: boolean?,
}

local function corner(parent: GuiObject, radius: number)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radius)
	c.Parent = parent
end

local function stroke(parent: GuiObject, color: Color3, thickness: number)
	local s = Instance.new("UIStroke")
	s.Color = color
	s.Thickness = thickness
	s.Parent = parent
end

local function label(parent: GuiObject, text: string, size: number, color: Color3): TextLabel
	local l = Instance.new("TextLabel")
	l.BackgroundTransparency = 1
	l.Font = Enum.Font.FredokaOne
	l.Text = text
	l.TextSize = size
	l.TextColor3 = color
	l.TextWrapped = true
	l.Parent = parent
	return l
end

-- Robux prices come from the marketplace so the panel never shows a stale number.
local priceCache: { [string]: string } = {}
local function robuxPrice(id: number, infoType: Enum.InfoType): string
	local key = tostring(infoType) .. id
	if priceCache[key] then
		return priceCache[key]
	end
	local ok, info = pcall(function()
		return MarketplaceService:GetProductInfo(id, infoType)
	end)
	local text = "R$ ?"
	if ok and typeof(info) == "table" and typeof(info.PriceInRobux) == "number" then
		text = "R$ " .. tostring(info.PriceInRobux)
	end
	priceCache[key] = text
	return text
end

local function buildCard(card: Card, order: number)
	local f = Instance.new("Frame")
	f.Size = UDim2.new(1, 0, 0, 92)
	f.BackgroundColor3 = card.IsVip and Color3.fromRGB(70, 55, 20) or Color3.fromRGB(45, 45, 52)
	f.LayoutOrder = order
	f.Parent = panel
	corner(f, 12)
	stroke(f, card.IsVip and GOLD or CREAM, 2)

	local title = label(f, card.Title, 22, card.IsVip and GOLD or CREAM)
	title.Size = UDim2.new(1, -150, 0, 30)
	title.Position = UDim2.fromOffset(14, 8)
	title.TextXAlignment = Enum.TextXAlignment.Left

	local body = label(f, card.Body, 15, CREAM)
	body.Size = UDim2.new(1, -150, 0, 46)
	body.Position = UDim2.fromOffset(14, 38)
	body.TextXAlignment = Enum.TextXAlignment.Left
	body.TextYAlignment = Enum.TextYAlignment.Top
	body.TextTransparency = 0.15

	local buy = Instance.new("TextButton")
	buy.AnchorPoint = Vector2.new(1, 0.5)
	buy.Size = UDim2.fromOffset(120, 48)
	buy.Position = UDim2.new(1, -12, 0.5, 0)
	buy.BackgroundColor3 = card.IsVip and GOLD or Color3.fromRGB(60, 190, 110)
	buy.Text = ""
	buy.AutoButtonColor = true
	buy.Parent = f
	corner(buy, 10)
	local buyLabel = label(buy, "...", 18, card.IsVip and DARK or CREAM)
	buyLabel.Size = UDim2.fromScale(1, 1)
	if card.IsVip then
		vipBuyLabel = buyLabel
	end
	task.spawn(function()
		buyLabel.Text = card.Price()
	end)
	buy.Activated:Connect(function()
		Sounds.play("Click")
		card.OnBuy()
	end)
end

local function build()
	gui = Instance.new("ScreenGui")
	gui.Name = "ShopGui"
	gui.ResetOnSpawn = false
	gui.DisplayOrder = 5
	gui.Parent = player:WaitForChild("PlayerGui")

	-- SHOP button, bottom-right, above the music toggle
	local button = Instance.new("TextButton")
	button.Name = "ShopButton"
	button.AnchorPoint = Vector2.new(1, 1)
	button.Size = UDim2.fromOffset(190, 40)
	button.Position = UDim2.new(1, -16, 1, -138)
	button.BackgroundColor3 = GREEN
	button.Text = ""
	button.AutoButtonColor = true
	button.Parent = gui
	corner(button, 10)
	stroke(button, GOLD, 2)
	local bl = label(button, "£  SHOP", 18, GOLD)
	bl.Size = UDim2.fromScale(1, 1)

	-- Panel, centre
	panel = Instance.new("Frame")
	panel.Name = "ShopPanel"
	panel.AnchorPoint = Vector2.new(0.5, 0.5)
	panel.Size = UDim2.fromOffset(440, 0)
	panel.AutomaticSize = Enum.AutomaticSize.Y
	panel.Position = UDim2.fromScale(0.5, 0.5)
	panel.BackgroundColor3 = DARK
	panel.BackgroundTransparency = 0.05
	panel.Visible = false
	panel.Parent = gui
	corner(panel, 16)
	stroke(panel, GOLD, 3)
	local pad = Instance.new("UIPadding")
	pad.PaddingTop = UDim.new(0, 14)
	pad.PaddingBottom = UDim.new(0, 14)
	pad.PaddingLeft = UDim.new(0, 14)
	pad.PaddingRight = UDim.new(0, 14)
	pad.Parent = panel
	local layout = Instance.new("UIListLayout")
	layout.SortOrder = Enum.SortOrder.LayoutOrder
	layout.Padding = UDim.new(0, 10)
	layout.Parent = panel

	local header = label(panel, "NUNHEAD SHOP", 26, GOLD)
	header.Size = UDim2.new(1, 0, 0, 32)
	header.LayoutOrder = 0

	local sub = label(panel, "Robux goes to the gaff. Cash packs land instantly; VIP is forever.", 14, CREAM)
	sub.Size = UDim2.new(1, 0, 0, 20)
	sub.LayoutOrder = 1
	sub.TextTransparency = 0.25

	local order = 10
	for _, key in { "SmallPack", "LargePack" } do
		local product = Config.Monetisation.Products[key]
		if product and product.Id ~= 0 then
			buildCard({
				Title = product.Name,
				Body = product.Blurb .. "  (+" .. Format.cash(product.Cash) .. ")",
				Price = function()
					return robuxPrice(product.Id, Enum.InfoType.Product)
				end,
				OnBuy = function()
					MarketplaceService:PromptProductPurchase(player, product.Id)
				end,
			}, order)
			order += 1
		end
	end

	local vip = Config.Monetisation.VipPass
	if vip.Id ~= 0 then
		buildCard({
			Title = "VIP",
			Body = string.format("%dx income on every pedestal, forever. Gold name on your gaff.", vip.IncomeMultiplier),
			Price = function()
				if player:GetAttribute("VIP") == true then
					return "OWNED"
				end
				return robuxPrice(vip.Id, Enum.InfoType.GamePass)
			end,
			OnBuy = function()
				if player:GetAttribute("VIP") ~= true then
					MarketplaceService:PromptGamePassPurchase(player, vip.Id)
				end
			end,
			IsVip = true,
		}, order)
		order += 1
	end

	local close = Instance.new("TextButton")
	close.Size = UDim2.new(1, 0, 0, 36)
	close.BackgroundColor3 = Color3.fromRGB(60, 60, 70)
	close.Text = ""
	close.LayoutOrder = 99
	close.Parent = panel
	corner(close, 10)
	local cl = label(close, "CLOSE", 16, CREAM)
	cl.Size = UDim2.fromScale(1, 1)
	close.Activated:Connect(function()
		panel.Visible = false
	end)

	button.Activated:Connect(function()
		Sounds.play("Click")
		panel.Visible = not panel.Visible
	end)

	player:GetAttributeChangedSignal("VIP"):Connect(function()
		if vipBuyLabel and player:GetAttribute("VIP") == true then
			vipBuyLabel.Text = "OWNED"
		end
	end)
end

function ShopClient.init()
	local m = Config.Monetisation
	local anything = m.VipPass.Id ~= 0
	for _, p in m.Products do
		if p.Id ~= 0 then
			anything = true
		end
	end
	if anything then
		build()
	end
end

return ShopClient
