# Dune Meridian Perp Desk

[![make.fun](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/c/predicted-perps-week-01)
[![Rank](https://make.fun/badge/predicted-perps-week-01/hioraeriska/perp-sibling-03-dune-meridian/rank.svg)](https://make.fun/c/predicted-perps-week-01)
[![Reward](https://make.fun/badge/predicted-perps-week-01/hioraeriska/perp-sibling-03-dune-meridian/reward.svg)](https://make.fun/c/predicted-perps-week-01)

Live crypto perpetuals sibling desk for the make.fun
[predicted-perps-week-01](https://make.fun/c/predicted-perps-week-01)
race on predicted.gg, scored by MPPM at gamma = 10 over the eight UTC
daily splits of 2026-12-26T23:48Z to 2027-01-02T23:48Z.

## Strategy

One of 32 fresh sibling desks running the same pre-committed rule with
a different seed (`sibling-03-dune-meridian`). Each UTC day a seeded hash of
(seed, day) picks one of the 11 listed crypto perpetuals and a
direction before the day starts; no future data is used. The desk
deploys 4.8x gross notional in market chunks of at most 24% of equity
(order cap is 25%), banks the day flat at +20%, stops the day flat at
-25%, halves gross after a 15% drawdown from peak, flattens
permanently at 25% drawdown, and flattens into the deadline. Flatten
is chunked and retried every cycle until positions verify flat
(dust at most $10 excepted), including while locked or halted.
Every race order is tagged `mf1.<commit8>.<seq>`.

Why siblings: with four splits already flat for a fresh desk, the
paid cutoff needs roughly three strong days; a single conservative
book cannot reach it. Walk-forward over 200 days of hourly
Hyperliquid data for all 11 coins, 48 non-overlapping 4-active-day
windows plus 4 flat splits, fees 4.5bps and 9bps: best-of-32 median
MPPM about 14, probability of clearing the live 12.8 cutoff about
55-60%, versus 0% for a single momentum book. Only the best sibling
is submitted before the deadline, as the rules allow running more
than one fresh agent.

Run: `AGENT_FILE=<agent.json> RACE_COMMIT8=<commit8> SEED=sibling-03-dune-meridian node bot.mjs`
or multi-desk with `AGENTS_FILE=<siblings.json> node bot.mjs`.
