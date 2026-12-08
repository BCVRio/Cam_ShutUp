# Making money from Steal a Nunhead

How Roblox pays creators, what this game can sell, and what "advertising" means on the
platform. Figures checked 2026-12-08 against Roblox's own docs; the links at the bottom are
the places to re-check, because the rates move.

## The short version

Players never pay you in pounds. They buy **Robux** from Roblox, spend Robux inside your game,
and you keep a share of those Robux as *Earned Robux*. Earned Robux is converted to real money
through the **Developer Exchange (DevEx)**:

| Step | What happens |
|---|---|
| Player spends 100 Robux on a game pass in your game | you receive 70 Robux (Roblox keeps 30%) |
| You accumulate at least **30,000** Earned Robux | you can request a DevEx payout (one per calendar month) |
| DevEx converts at **US$0.0038 per Robux** | 30,000 Robux pays about **US$114** |

Roblox's own chart puts the typical developer's end-to-end share at roughly 25% of what players
spend, once the Robux purchase, the 30% platform cut and the DevEx rate are all accounted for.
So: yes, you make a profit when people play and spend. A free game earns nothing on its own;
you earn when players spend Robux in it, when Premium subscribers spend time in it, or when
ads are shown in it.

## DevEx requirements

* Account 13 or older, email verified, in good standing, and a tax form / Tipalti payment
  account on file (Roblox pays through Tipalti).
* At least 30,000 Earned Robux. Robux you bought or were given don't count.
* Requests go through Creator Hub > Finances > Developer Exchange.
* There is a higher 18+ rate for ID-verified adults in some regions. Check the
  "U.S. 18+ exchange rate" page before counting on it.

## What this game can sell

The game already has a cash economy, so the natural products are:

1. **Developer products** (consumable, bought repeatedly): cash packs (£500 / £5,000 / £50,000
   in-game cash for a few dozen Robux), a "luck boost" that raises rare spawn odds for 10 min,
   a second Cricket Bat swing, an instant base lock when the shield is on cooldown.
2. **Game passes** (bought once, kept forever): VIP (2x income, gold name tag), an extra row
   of pedestals, a private "Nunhead Cemetery" base skin, auto-collect so income banks itself.
3. **Premium Payouts**: Roblox pays creators a share of Premium subscription revenue in
   proportion to how long Premium members spend in the game. Nothing to build; it's automatic
   once the game is public.
4. Avatar items (a Ghost Nun habit, a MEGA FOX head) sold through the in-game Store tab. The
   split for avatar items changed in July 2026 (creator / game owner / Roblox); check the
   Creator Hub for the current numbers before relying on them.

Implementation is standard Roblox: `MarketplaceService:PromptProductPurchase` and
`ProcessReceipt` on the server for dev products, `UserOwnsGamePassAsync` for passes. Economy
and Carry services already hold the hooks (`EconomyService.addCash`, pedestal counts in
`Config`).

## What is on sale now (set up 2026-12-08)

| Item | Type | Id | Price | Gives |
|---|---|---|---|---|
| Nunhead Nest Egg | Developer product | 3741605944 | 79 R$ | +£5,000 cash, instantly |
| Dulwich Money | Developer product | 3741606065 | 499 R$ | +£50,000 cash, instantly |
| VIP | Game pass | 2115132866 | 249 R$ | 2x income on every pedestal, gold sign, forever |

Where things are:

- Prices are set on the Creator Dashboard, not in code: Monetization >
  Developer Products (or > Passes) > the item > Sales. The in-game panel reads
  the price from Roblox (`GetProductInfo`) every session, so a price change on
  the dashboard shows up in the game without a republish.
- What a purchase *gives* is in `src/shared/Config.luau` under
  `Monetisation` (`Cash` per pack, `IncomeMultiplier` for VIP). Change that,
  commit, run Build & Publish.
- Adding a product: create it on the dashboard, copy its id into
  `Config.Monetisation.Products`, add a card in `src/client/ShopClient.luau`.
- "Managed pricing" (Roblox adjusts the price per region) was left OFF on all
  three. Turning it on asks for a one-time acknowledgement on the dashboard;
  the owner should read and accept that themselves.
- Robux from these go to the Steal a Nunhead experience's owner account
  (MrMetaverse2000), 70% after Roblox's cut. Earnings show under Finances.

## Advertising: two different things

**Ads that earn you money** (Immersive Ads / Rewarded Video). You place ad units in the map
(billboards on Evelina Road, a "watch an ad for £2,000" kiosk by the belt) and Roblox sells
the inventory. As of February 2026 Rewarded Video is open to any public, unrestricted
experience with more than 2,000 unique monthly visitors; Immersive Ads have their own
eligibility tab in Creator Hub > Monetization > Immersive Ads. Eligibility doesn't guarantee
fill, and the account should be ID verified. This is worth adding once the game has a steady
player base, not before.

**Ads that cost you money** (Ads Manager / Sponsored Experiences). You pay Robux to have the
game shown on the Roblox home page or inside other games. This is how new games get their
first players; budgets start at a few hundred Robux a day. Don't spend here until the first
play sessions show people staying and coming back (watch the Analytics tab).

## What to do, in order

1. ~~Keep the game private until the asset uploads land.~~ Done: assets uploaded, game public.
2. ~~Set it to Public.~~ Done 2026-12-08, but only for ages 16+ until the owner verifies
   identity, turns on 2-step verification and fills the content rating questionnaire on
   the dashboard (Audience > Manage audience lists the steps). Under-16 reach also needs
   100 highly engaged players or the refundable 1,000 Robux "Kids & Select" fee.
3. ~~Add two developer products and one VIP pass.~~ Done, see the table above. Watch what sells.
4. After the first month, if retention is decent, try a small Ads Manager campaign.
5. At 2,000+ monthly visitors, apply the Rewarded Video / Immersive Ads units.
6. Verify ID on the account: it lifts the audio upload quota, unlocks under-16 players,
   and is needed for ads and for DevEx.

## Sources

* [Developer Exchange](https://create.roblox.com/docs/production/monetization/developer-exchange)
  (rate, 30,000 minimum, requirements)
* [U.S. 18+ exchange rate](https://create.roblox.com/docs/en-us/production/monetization/18-plus-devex-rate)
* [Earn on Roblox](https://create.roblox.com/docs/production/earn-on-roblox) (passes keep 70%,
  developer share chart)
* [Monetize your experiences](https://create.roblox.com/docs/monetize-experiences)
* [Immersive ads](https://create.roblox.com/docs/production/monetization/immersive-ads)
* [Rewarded Video ads now available to all ads-eligible creators](https://devforum.roblox.com/t/rewarded-video-ads-are-now-available-to-all-ads-eligible-creators/4063278)
  (DevForum, February 2026)
* [Roblox expands advertising platform](https://about.roblox.com/newsroom/2026/01/roblox-expands-advertising-platform)
