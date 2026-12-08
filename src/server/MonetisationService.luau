--!strict
-- Robux products: cash packs (developer products) and the VIP pass (game pass).
--
-- Ids live in Config.Monetisation and come from the Creator Dashboard
-- (Monetization > Developer Products / Passes). An id of 0 disables that product.
--
-- Developer products go through MarketplaceService.ProcessReceipt, which Roblox calls on
-- the server after a purchase and retries until we return PurchaseGranted. The cash is
-- added to the live profile, so the normal autosave / leave save persists it.

local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared.Config)
local Format = require(Shared.Format)
local Remotes = require(Shared.Remotes)

local EconomyService = require(script.Parent.EconomyService)

local MonetisationService = {}

-- PurchaseIds we have already granted this server session (Roblox retries receipts)
local granted: { [string]: boolean } = {}

local function notify(player: Player, message: string, kind: string)
	Remotes.get(Remotes.Names.Notify):FireClient(player, message, kind)
end

local function productById(productId: number)
	for key, product in Config.Monetisation.Products do
		if product.Id ~= 0 and product.Id == productId then
			return key, product
		end
	end
	return nil, nil
end

local function processReceipt(receipt: { [string]: any }): Enum.ProductPurchaseDecision
	local purchaseId = tostring(receipt.PurchaseId)
	if granted[purchaseId] then
		return Enum.ProductPurchaseDecision.PurchaseGranted
	end

	local player = Players:GetPlayerByUserId(receipt.PlayerId)
	if not player then
		-- They left; Roblox will call us again when they're next in a server.
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end

	local key, product = productById(receipt.ProductId)
	if not product then
		warn("[Monetisation] receipt for unknown product", receipt.ProductId)
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end

	EconomyService.addCash(player, product.Cash)
	granted[purchaseId] = true
	notify(player, string.format("%s: +%s. Spend it wisely.", product.Name, Format.cash(product.Cash)), "good")
	Remotes.get(Remotes.Names.PlaySound):FireClient(player, "Collect")
	print(string.format("[Monetisation] %s bought %s (%s)", player.Name, key :: string, purchaseId))
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

local function refreshVip(player: Player)
	local passId = Config.Monetisation.VipPass.Id
	if passId == 0 then
		return
	end
	local ok, owns = pcall(function()
		return MarketplaceService:UserOwnsGamePassAsync(player.UserId, passId)
	end)
	if ok and owns then
		MonetisationService.grantVip(player)
	end
end

function MonetisationService.isVip(player: Player): boolean
	return player:GetAttribute("VIP") == true
end

-- Income multiplier for a player's plot (used by EconomyService's income tick).
function MonetisationService.incomeMultiplier(player: Player?): number
	if player and MonetisationService.isVip(player) then
		return Config.Monetisation.VipPass.IncomeMultiplier
	end
	return 1
end

function MonetisationService.grantVip(player: Player)
	if MonetisationService.isVip(player) then
		return
	end
	player:SetAttribute("VIP", true)
	notify(player, string.format("VIP! %dx income on everything you own.", Config.Monetisation.VipPass.IncomeMultiplier), "good")
end

function MonetisationService.setup(player: Player)
	task.spawn(refreshVip, player)
end

function MonetisationService.init()
	EconomyService.incomeMultiplier = MonetisationService.incomeMultiplier
	MarketplaceService.ProcessReceipt = processReceipt

	MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(player: Player, passId: number, purchased: boolean)
		if purchased and passId == Config.Monetisation.VipPass.Id then
			MonetisationService.grantVip(player)
		end
	end)
end

return MonetisationService
