import ADDRESSES from '../helpers/coreAssets.json'
import { FetchOptions, SimpleAdapter } from "../adapters/types";
import { CHAIN } from "../helpers/chains";
import { METRIC } from "../helpers/metrics";
import { addTokensReceived } from "../helpers/token";

// waterFeeReceiver and teamFeeReceiver in the vault contracts, both paid in tx 0xd2947046918055ada762c5db3285b052f2e24431301d9c422eb16541c8dae249
const LENDERS_WALLET = '0x1b5e59759577fa0079e2a35bc89143bc0603d546'
const TEAM_WALLET = '0xD5aC6419635Aa6352EbaDe0Ab42d25FbFa570D21'

// VaultkaTreasury 0x9bb5020ec1e42e4ef32d634f595734f7ca9f0ea4 splits the team's share, what is left after these two is the protocol's
const VKA_STAKERS_SHARE = 0.6
const VKA_BUYBACK_SHARE = 0.3

// 2025-01-22 10:00 UTC: 20% moves from buybacks to a lending vault deposit for the treasury owner, from tx 0x559ecd35ff637612df87103b9b57701c59acd331c7053ccc6b2bf1a8e1e2121c
const BUYBACK_CUT_TIMESTAMP = 1737540000
const VKA_BUYBACK_SHARE_AFTER_CUT = 0.1

// Leveraged vaults and their reward handlers, owned by 0xc358399fe89d5f3420329ea7c9d9727bf410e90a or 0x8d13b013edfd6e51e2b31e8b3629b115db8a6f13
const VAULTS = new Set([
  '0x88d7500af99f11ff52e9f185c7aafbdf9acabd93', // VodkaV1
  '0x0e8a12e59c2c528333e84a12b0fa4b817a35909a', // VodkaV1A
  '0x9198989a85e35adec46309e06684dca444c9cf27', // VodkaV2
  '0x316142c166ada230d0afad9493ef4bf053289269', // VodkaV2DN
  '0xa77943a1b736989115d24ca1bdc19713c1eecf34', // GlpRewardHandler
  '0x45bec5bb0ee87181a7aa20402c66a6dc4a923758', // Sake
  '0xc53a53552191bee184557a15f114a87a757e5b6f', // SakeV2
  '0x7fe1a53c23c0a7a6c9df6560518dde36e1dd1184', // SakeV3
  '0x739fe1be8cbbeaea96fea55c4052cd87796c0a89', // Rum
  '0xe793681cd864f232f36232ff6dc21cffd48fb3f2', // HlpRewardHandler
  '0x482368a8e701a913aa53cb2ece40f370c074fc7b', // Gin
  '0xdb8fb776b31bcd67d1c06e565cc63a366218559c', // AlpRewardHandler
  '0x9ef87c85592a6722e2a3b314aec722365f3fbf4d', // KlpVault
  '0x2ca8f196abc23d887c07abe6f2cb0ffefb19c39a', // KlpVault reward handler
])

// Water vaults, where the lenders deposit
const LENDING_VAULTS = new Set([
  '0xc99c6427cb0b824207606dc2745a512c6b066e7c', // VodkaV1 Water
  '0x9045ae36f963b7184861bdce205ea8b08913b48c', // VodkaV2 Water
  '0x806e8538fc05774ea83d9428f778e423f6492475', // SakeV2 Water
])

const fetch = async (options: FetchOptions) => {
  const tokens = [ADDRESSES.arbitrum.USDC_CIRCLE, ADDRESSES.arbitrum.USDC]
  // The two wallets also swap and move their own funds, so only payments from Vaultka contracts count
  const received = (target: string, payers: Set<string>) =>
    addTokensReceived({ options, tokens, target, logFilter: (log: any) => payers.has(log.from) })

  const lenderShare = await received(LENDERS_WALLET, VAULTS)
  const performanceFees = await received(TEAM_WALLET, VAULTS)
  const withdrawalFees = await received(TEAM_WALLET, LENDING_VAULTS)

  const dailyRevenue = options.createBalances()
  dailyRevenue.addBalances(performanceFees, METRIC.PERFORMANCE_FEES)
  dailyRevenue.addBalances(withdrawalFees, METRIC.DEPOSIT_WITHDRAW_FEES)

  const dailyFees = dailyRevenue.clone()
  dailyFees.addBalances(lenderShare, METRIC.ASSETS_YIELDS)

  const dailySupplySideRevenue = lenderShare.clone(1, 'Assets Yields To Lenders')

  const buybackShare = options.startTimestamp >= BUYBACK_CUT_TIMESTAMP ? VKA_BUYBACK_SHARE_AFTER_CUT : VKA_BUYBACK_SHARE
  const dailyHoldersRevenue = dailyRevenue.clone(VKA_STAKERS_SHARE, METRIC.STAKING_REWARDS)
  dailyHoldersRevenue.addBalances(dailyRevenue.clone(buybackShare), METRIC.TOKEN_BUY_BACK)
  const dailyProtocolRevenue = dailyRevenue.clone(1 - VKA_STAKERS_SHARE - buybackShare)

  return { dailyFees, dailyRevenue, dailyProtocolRevenue, dailyHoldersRevenue, dailySupplySideRevenue }
};

const adapter: SimpleAdapter = {
  version: 2,
  pullHourly: true,
  fetch,
  chains: [CHAIN.ARBITRUM],
  start: '2023-08-09',
  methodology: {
    Fees: "Share of the leveraged vaults' profits that goes to the lenders and to the team, plus withdrawal fees, paid in USDC or USDC.e (excludes the profits kept by the vault users and fees paid in other tokens).",
    Revenue: "The team's share of the leveraged vaults' profits, plus withdrawal fees, paid in USDC or USDC.e (excludes fees paid in other tokens).",
    ProtocolRevenue: "Part of the team's share and withdrawal fees left to the protocol by the split rule of the Vaultka treasury contract: 10%, and 30% since 2025-01-22.",
    HoldersRevenue: "Part of the team's share and withdrawal fees assigned to VKA holders by the split rule of the Vaultka treasury contract: 60% to VKA stakers and 30% to VKA buybacks (10% since 2025-01-22).",
    SupplySideRevenue: "Share of the leveraged vaults' profits set aside for the lenders who fund the leverage, paid in USDC or USDC.e (excludes shares paid in other tokens).",
  },
  breakdownMethodology: {
    Fees: {
      [METRIC.ASSETS_YIELDS]: "Share of the leveraged vaults' profits set aside for the lenders.",
      [METRIC.PERFORMANCE_FEES]: "Share of the leveraged vaults' profits taken by the team, together with the withdrawal fees of these vaults.",
      [METRIC.DEPOSIT_WITHDRAW_FEES]: "Fees paid by lenders when they withdraw from the lending vaults.",
    },
    Revenue: {
      [METRIC.PERFORMANCE_FEES]: "Share of the leveraged vaults' profits taken by the team, together with the withdrawal fees of these vaults.",
      [METRIC.DEPOSIT_WITHDRAW_FEES]: "Fees paid by lenders when they withdraw from the lending vaults.",
    },
    ProtocolRevenue: {
      [METRIC.PERFORMANCE_FEES]: "10% of the team's share of the leveraged vaults' profits and of the withdrawal fees of these vaults, 30% since 2025-01-22.",
      [METRIC.DEPOSIT_WITHDRAW_FEES]: "10% of the withdrawal fees of the lending vaults, 30% since 2025-01-22.",
    },
    HoldersRevenue: {
      [METRIC.STAKING_REWARDS]: "60% of the team's share and withdrawal fees, set aside for VKA stakers.",
      [METRIC.TOKEN_BUY_BACK]: "30% of the team's share and withdrawal fees, set aside for VKA buybacks, 10% since 2025-01-22.",
    },
    SupplySideRevenue: {
      'Assets Yields To Lenders': "Share of the leveraged vaults' profits set aside for the lenders.",
    },
  },
};
export default adapter;
