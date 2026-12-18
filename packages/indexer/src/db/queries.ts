import type Database from "better-sqlite3";
import type {
  Block,
  BlockSupply,
  Transaction,
  Output,
  Input,
  Peer,
  PriceHistoryPoint,
} from "@navio-blocks/shared";
import type { TokenCollectionRecord, NftItemRecord } from "../sync/block.js";

export interface BscWnavBurnInsert {
  tx_hash: string;
  log_index: number;
  block_number: number;
  timestamp: number;
  from_address: string | null;
  amount: string;
  note: string | null;
}

export interface NavioAuditOutgoingRow {
  spend_tx_hash: string;
  block_height: number;
  amount_sat: string;
  /** 1 = reconciled 1:1 to burn(s); 0 = unmatched outflow (inconsistency). */
  matched?: number;
}

export interface NavioAuditStakeEventRow {
  tx_hash: string;
  event_type: "stake" | "unstake";
  block_height: number;
  amount_sat: string;
}

/** A burn with no matching payout yet — a pending payout. */
export interface NavioAuditAwaitingRow {
  tx_hash: string | null;
  amount_sat: string;
  timestamp: number;
  note: string | null;
}

export interface NavioAuditMetaRow {
  balance_sat: string;
  /** Cumulative staking rewards earned (owned coinbase outputs from PoS blocks), sats. */
  earned_rewards_sat: string;
  synced_height: number;
  chain_tip: number;
  error_message: string | null;
  updated_at: number;
  /** Burn↔payout reconciliation snapshot (sats / counts). */
  settled_sat?: string;
  awaiting_sat?: string;
  unmatched_payout_sat?: string;
  unmatched_payout_count?: number;
}

/** A single p2pmsg time-series snapshot to persist. */
export interface StakingSnapshotInsert {
  timestamp: number;
  network: string;
  node_height: number;
  active_commitments: number;
  delegated_commitments: number;
  db_active: number;
  db_delegated: number;
}

export interface NodeSnapshotInsert {
  timestamp: number;
  network: string;
  total: number;
  listening: number;
  active: number;
}

export interface P2pmsgSnapshotInsert {
  timestamp: number;
  network: string;
  enabled: number;
  relay_capable_peers: number;
  total_peers: number;
  agg_available: number;
  agg_extra_fee_per_candidate: number;
  orders_count: number;
  orders_bytes: number;
  rfqs_count: number;
  pings_received: number;
  identity_pubkey: string | null;
  inbox_pubkey: string | null;
}

export class Queries {
  private stmtInsertBlock;
  private stmtInsertTx;
  private stmtInsertOutput;
  private stmtInsertInput;
  private stmtGetSyncHeight;
  private stmtSetSyncHeight;
  private stmtGetBlockByHeight;
  private stmtGetBlockByHash;
  private stmtDeleteBlock;
  private stmtDeleteTxsByBlock;
  private stmtDeleteOutputsByBlock;
  private stmtDeleteInputsByBlock;
  private stmtUpsertPeer;
  private stmtGetPeerByAddr;
  private stmtUpdatePeerById;
  private stmtDedupePeersByAddr;
  private stmtDeletePeerByAddr;
  private stmtDeleteOldPeers;
  private stmtInsertPrice;
  private stmtGetLatestPriceTs;
  private stmtGetEarliestPriceTs;
  private stmtGetPriceCount;
  private stmtInsertBlockSupply;
  private stmtGetBlockSupply;
  private stmtGetLatestSupply;
  private stmtGetTotalBurned;
  private stmtDeleteBlockSupply;
  private stmtInsertTokenCollection;
  private stmtInsertNftItem;
  private stmtGetSyncState;
  private stmtSetSyncState;
  private stmtInsertBscWnavBurn;
  private stmtBscWnavBurnsAsc;
  private stmtDeleteAllNavioAuditAwaiting;
  private stmtInsertNavioAuditAwaiting;
  private stmtListNavioAuditAwaiting;
  private stmtCountNavioAuditAwaiting;
  private stmtDeleteAllNavioAuditOutgoing;
  private stmtInsertNavioAuditOutgoing;
  private stmtUpsertNavioAuditMeta;
  private stmtGetNavioAuditMeta;
  private stmtListNavioAuditOutgoing;
  private stmtCountNavioAuditOutgoing;
  private stmtDeleteAllNavioAuditStakeEvents;
  private stmtInsertNavioAuditStakeEvent;
  private stmtListNavioAuditStakeEvents;
  private stmtCountNavioAuditStakeEvents;
  private stmtListStakeOutputKeys;
  private stmtStakeTxids;
  private stmtUnstakeTxids;
  private stmtCoinbaseRewardTxids;
  private stmtFeeByTxid;
  private stmtBlockTimestamps;
  private stmtInsertP2pmsg;
  private stmtLatestP2pmsg;
  private stmtP2pmsgAtOrBefore;
  private stmtP2pmsgHistory;
  private stmtPruneP2pmsg;
  private stmtInsertStakingStats;
  private stmtPruneStakingStats;
  private stmtStakeCommitmentCounts;
  private stmtInsertNodeStats;
  private stmtPruneNodeStats;
  private stmtPeerPresence;

  constructor(private db: Database.Database) {
    this.stmtInsertBlock = db.prepare(`
      INSERT OR REPLACE INTO blocks
        (height, hash, prev_hash, timestamp, version, merkle_root, bits, nonce, difficulty, size, weight, tx_count, is_pos, is_blsct, chainwork)
      VALUES
        (@height, @hash, @prev_hash, @timestamp, @version, @merkle_root, @bits, @nonce, @difficulty, @size, @weight, @tx_count, @is_pos, @is_blsct, @chainwork)
    `);

    this.stmtInsertTx = db.prepare(`
      INSERT OR REPLACE INTO transactions
        (txid, block_height, tx_index, version, size, vsize, locktime, is_coinbase, is_blsct, input_count, output_count, has_token, raw_json)
      VALUES
        (@txid, @block_height, @tx_index, @version, @size, @vsize, @locktime, @is_coinbase, @is_blsct, @input_count, @output_count, @has_token, @raw_json)
    `);

    this.stmtInsertOutput = db.prepare(`
      INSERT OR REPLACE INTO outputs
        (output_hash, txid, n, value_sat, address, spending_key, ephemeral_key, blinding_key, view_tag, is_blsct, output_type, spk_type, spk_hex, token_id, predicate, predicate_hex, predicate_args_json, delegated)
      VALUES
        (@output_hash, @txid, @n, @value_sat, @address, @spending_key, @ephemeral_key, @blinding_key, @view_tag, @is_blsct, @output_type, @spk_type, @spk_hex, @token_id, @predicate, @predicate_hex, @predicate_args_json, @delegated)
    `);

    this.stmtInsertInput = db.prepare(`
      INSERT OR REPLACE INTO inputs
        (txid, vin, prev_out, is_coinbase)
      VALUES
        (@txid, @vin, @prev_out, @is_coinbase)
    `);

    this.stmtGetSyncHeight = db.prepare(
      `SELECT value FROM sync_state WHERE key = 'sync_height'`
    );

    this.stmtSetSyncHeight = db.prepare(`
      INSERT OR REPLACE INTO sync_state (key, value) VALUES ('sync_height', @value)
    `);

    this.stmtGetBlockByHeight = db.prepare(
      `SELECT * FROM blocks WHERE height = ?`
    );

    this.stmtGetBlockByHash = db.prepare(
      `SELECT * FROM blocks WHERE hash = ?`
    );

    this.stmtDeleteBlock = db.prepare(`DELETE FROM blocks WHERE height = ?`);

    this.stmtDeleteTxsByBlock = db.prepare(
      `DELETE FROM transactions WHERE block_height = ?`
    );

    this.stmtDeleteOutputsByBlock = db.prepare(`
      DELETE FROM outputs WHERE txid IN (
        SELECT txid FROM transactions WHERE block_height = ?
      )
    `);

    this.stmtDeleteInputsByBlock = db.prepare(`
      DELETE FROM inputs WHERE txid IN (
        SELECT txid FROM transactions WHERE block_height = ?
      )
    `);

    this.stmtUpsertPeer = db.prepare(`
      INSERT OR REPLACE INTO peers
        (id, addr, subversion, services, country, city, lat, lon, last_seen, first_seen, last_handshake)
      VALUES
        (@id, @addr, @subversion, @services, @country, @city, @lat, @lon, @last_seen, @first_seen, @last_handshake)
    `);

    this.stmtGetPeerByAddr = db.prepare(
      `SELECT id, first_seen
       FROM peers
       WHERE addr = ?
       ORDER BY last_seen DESC, id DESC
       LIMIT 1`
    );

    this.stmtUpdatePeerById = db.prepare(`
      UPDATE peers
      SET
        addr = @addr,
        -- Gossip-only sightings carry no user agent; keep the version we learned
        -- from an earlier handshake instead of blanking it every refresh.
        subversion = COALESCE(NULLIF(@subversion, ''), subversion),
        services = @services,
        country = @country,
        city = @city,
        lat = @lat,
        lon = @lon,
        last_seen = @last_seen,
        first_seen = @first_seen,
        last_handshake = CASE
          WHEN @last_handshake IS NULL THEN last_handshake
          WHEN last_handshake IS NULL THEN @last_handshake
          WHEN @last_handshake > last_handshake THEN @last_handshake
          ELSE last_handshake
        END
      WHERE id = @id
    `);

    this.stmtDedupePeersByAddr = db.prepare(`
      DELETE FROM peers
      WHERE rowid NOT IN (
        SELECT MAX(rowid)
        FROM peers
        GROUP BY addr
      )
    `);

    this.stmtDeletePeerByAddr = db.prepare(
      `DELETE FROM peers WHERE addr = ?`
    );

    this.stmtDeleteOldPeers = db.prepare(
      `DELETE FROM peers WHERE last_seen < ?`
    );

    this.stmtInsertPrice = db.prepare(`
      INSERT OR REPLACE INTO price_history
        (timestamp, price_usd, price_btc, volume_24h, market_cap)
      VALUES
        (@timestamp, @price_usd, @price_btc, @volume_24h, @market_cap)
    `);

    this.stmtGetLatestPriceTs = db.prepare(
      `SELECT timestamp FROM price_history ORDER BY timestamp DESC LIMIT 1`
    );

    this.stmtGetEarliestPriceTs = db.prepare(
      `SELECT timestamp FROM price_history ORDER BY timestamp ASC LIMIT 1`
    );

    this.stmtGetPriceCount = db.prepare(
      `SELECT COUNT(*) AS count FROM price_history`
    );

    this.stmtInsertBlockSupply = db.prepare(`
      INSERT OR REPLACE INTO block_supply
        (height, block_reward, fees_burned, fees_collected, total_supply)
      VALUES
        (@height, @block_reward, @fees_burned, @fees_collected, @total_supply)
    `);

    this.stmtInsertTokenCollection = db.prepare(`
      INSERT OR REPLACE INTO token_collections
        (token_id, token_type, public_key, max_supply, metadata_json, create_txid, create_output_hash, create_height, create_timestamp)
      VALUES
        (@token_id, @token_type, @public_key, @max_supply, @metadata_json, @create_txid, @create_output_hash, @create_height, @create_timestamp)
    `);

    this.stmtInsertNftItem = db.prepare(`
      INSERT OR REPLACE INTO nft_items
        (token_id, nft_index, nft_id, metadata_json, mint_txid, mint_output_hash, mint_height, mint_timestamp)
      VALUES
        (@token_id, @nft_index, @nft_id, @metadata_json, @mint_txid, @mint_output_hash, @mint_height, @mint_timestamp)
    `);

    this.stmtGetSyncState = db.prepare(
      `SELECT value FROM sync_state WHERE key = ?`
    );

    this.stmtSetSyncState = db.prepare(
      `INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)`
    );

    this.stmtInsertBscWnavBurn = db.prepare(`
      INSERT OR IGNORE INTO bsc_wnav_burns
        (tx_hash, log_index, block_number, timestamp, from_address, amount, note)
      VALUES
        (@tx_hash, @log_index, @block_number, @timestamp, @from_address, @amount, @note)
    `);

    // Burns are stored already scoped to this deployment's note prefix (the BSC
    // watcher filters on insert), so no note clause is needed here. Ordered
    // oldest-first for FIFO reconciliation against payouts.
    this.stmtBscWnavBurnsAsc = db.prepare(
      `SELECT amount, timestamp, tx_hash, note FROM bsc_wnav_burns ORDER BY timestamp ASC, block_number ASC, log_index ASC`
    );

    this.stmtDeleteAllNavioAuditAwaiting = db.prepare(
      `DELETE FROM navio_audit_awaiting`
    );
    this.stmtInsertNavioAuditAwaiting = db.prepare(`
      INSERT INTO navio_audit_awaiting (tx_hash, amount_sat, timestamp, note)
      VALUES (@tx_hash, @amount_sat, @timestamp, @note)
    `);
    this.stmtListNavioAuditAwaiting = db.prepare(`
      SELECT tx_hash, amount_sat, timestamp, note
      FROM navio_audit_awaiting
      ORDER BY timestamp DESC
      LIMIT ? OFFSET ?
    `);
    this.stmtCountNavioAuditAwaiting = db.prepare(
      `SELECT COUNT(*) AS count FROM navio_audit_awaiting`
    );

    this.stmtDeleteAllNavioAuditOutgoing = db.prepare(
      `DELETE FROM navio_audit_outgoing`
    );

    this.stmtInsertNavioAuditOutgoing = db.prepare(`
      INSERT INTO navio_audit_outgoing (spend_tx_hash, block_height, amount_sat, matched)
      VALUES (@spend_tx_hash, @block_height, @amount_sat, @matched)
    `);

    this.stmtUpsertNavioAuditMeta = db.prepare(`
      INSERT OR REPLACE INTO navio_audit_meta
        (id, balance_sat, earned_rewards_sat, synced_height, chain_tip, error_message, updated_at,
         settled_sat, awaiting_sat, unmatched_payout_sat, unmatched_payout_count)
      VALUES
        (1, @balance_sat, @earned_rewards_sat, @synced_height, @chain_tip, @error_message, @updated_at,
         @settled_sat, @awaiting_sat, @unmatched_payout_sat, @unmatched_payout_count)
    `);

    this.stmtGetNavioAuditMeta = db.prepare(
      `SELECT balance_sat, earned_rewards_sat, synced_height, chain_tip, error_message, updated_at,
              settled_sat, awaiting_sat, unmatched_payout_sat, unmatched_payout_count
       FROM navio_audit_meta WHERE id = 1`
    );

    this.stmtListNavioAuditOutgoing = db.prepare(`
      SELECT spend_tx_hash, block_height, amount_sat, matched
      FROM navio_audit_outgoing
      ORDER BY block_height DESC, spend_tx_hash DESC
      LIMIT ? OFFSET ?
    `);

    this.stmtCountNavioAuditOutgoing = db.prepare(
      `SELECT COUNT(*) AS count FROM navio_audit_outgoing`
    );

    this.stmtDeleteAllNavioAuditStakeEvents = db.prepare(
      `DELETE FROM navio_audit_stake_events`
    );

    this.stmtInsertNavioAuditStakeEvent = db.prepare(`
      INSERT OR REPLACE INTO navio_audit_stake_events (tx_hash, event_type, block_height, amount_sat)
      VALUES (@tx_hash, @event_type, @block_height, @amount_sat)
    `);

    this.stmtListNavioAuditStakeEvents = db.prepare(`
      SELECT tx_hash, event_type, block_height, amount_sat
      FROM navio_audit_stake_events
      ORDER BY block_height DESC, tx_hash DESC
      LIMIT ? OFFSET ?
    `);

    this.stmtCountNavioAuditStakeEvents = db.prepare(
      `SELECT COUNT(*) AS count FROM navio_audit_stake_events`
    );

    // (txid:n) of every output the explorer has classified as a staked
    // commitment. Used by the audit sync to tag which owned outputs are stakes.
    this.stmtListStakeOutputKeys = db.prepare(
      `SELECT txid, n FROM outputs WHERE output_type = 'stake'`
    );

    // Txs that CREATE a staked commitment (a stakelock / re-stake).
    this.stmtStakeTxids = db.prepare(
      `SELECT DISTINCT txid FROM outputs WHERE output_type = 'stake'`
    );

    // Txs that SPEND a staked commitment (a stakeunlock / re-stake).
    this.stmtUnstakeTxids = db.prepare(
      `SELECT DISTINCT i.txid AS txid
       FROM inputs i JOIN outputs o ON i.prev_out = o.output_hash
       WHERE o.output_type = 'stake'`
    );

    // Coinbase reward txs above block 1 (block 1 mints the whole supply; PoW
    // blocks 2..nLastPOWHeight carry 0 reward; PoS blocks pay the staker). The
    // audit wallet's owned outputs in these are its earned staking rewards.
    this.stmtCoinbaseRewardTxids = db.prepare(
      `SELECT txid FROM transactions WHERE is_coinbase = 1 AND block_height > 1`
    );

    // Explicit BLSCT network fee per tx: the value of its PAY_FEE output(s).
    // Used to strip the fee out of audit-wallet payout amounts so "distributed"
    // reflects the coin actually delivered to the recipient, not the fee.
    this.stmtBlockTimestamps = db.prepare(
      `SELECT height, timestamp FROM blocks WHERE timestamp IS NOT NULL`
    );

    this.stmtFeeByTxid = db.prepare(
      `SELECT txid, COALESCE(SUM(value_sat), 0) AS fee
       FROM outputs WHERE output_type = 'fee' GROUP BY txid`
    );

    this.stmtGetBlockSupply = db.prepare(
      `SELECT * FROM block_supply WHERE height = ?`
    );

    this.stmtGetLatestSupply = db.prepare(
      `SELECT * FROM block_supply ORDER BY height DESC LIMIT 1`
    );

    this.stmtGetTotalBurned = db.prepare(
      `SELECT COALESCE(SUM(fees_burned), 0) AS total_burned FROM block_supply`
    );

    this.stmtDeleteBlockSupply = db.prepare(
      `DELETE FROM block_supply WHERE height = ?`
    );

    this.stmtInsertP2pmsg = db.prepare(`
      INSERT OR REPLACE INTO p2pmsg_stats
        (timestamp, network, enabled, relay_capable_peers, total_peers,
         agg_available, agg_extra_fee_per_candidate, orders_count, orders_bytes,
         rfqs_count, pings_received, identity_pubkey, inbox_pubkey)
      VALUES
        (@timestamp, @network, @enabled, @relay_capable_peers, @total_peers,
         @agg_available, @agg_extra_fee_per_candidate, @orders_count, @orders_bytes,
         @rfqs_count, @pings_received, @identity_pubkey, @inbox_pubkey)
    `);

    this.stmtLatestP2pmsg = db.prepare(
      `SELECT * FROM p2pmsg_stats WHERE network = ? ORDER BY timestamp DESC LIMIT 1`
    );

    this.stmtP2pmsgAtOrBefore = db.prepare(
      `SELECT * FROM p2pmsg_stats
       WHERE network = ? AND timestamp <= ?
       ORDER BY timestamp DESC LIMIT 1`
    );

    this.stmtP2pmsgHistory = db.prepare(
      `SELECT * FROM p2pmsg_stats
       WHERE network = ? AND timestamp >= ?
       ORDER BY timestamp ASC`
    );

    this.stmtPruneP2pmsg = db.prepare(
      `DELETE FROM p2pmsg_stats WHERE network = ? AND timestamp < ?`
    );

    this.stmtInsertStakingStats = db.prepare(`
      INSERT OR REPLACE INTO staking_stats
        (timestamp, network, node_height, active_commitments, delegated_commitments, db_active, db_delegated)
      VALUES
        (@timestamp, @network, @node_height, @active_commitments, @delegated_commitments, @db_active, @db_delegated)
    `);
    this.stmtPruneStakingStats = db.prepare(
      `DELETE FROM staking_stats WHERE network = ? AND timestamp < ?`
    );
    this.stmtInsertNodeStats = db.prepare(`
      INSERT OR REPLACE INTO node_stats (timestamp, network, total, listening, active)
      VALUES (@timestamp, @network, @total, @listening, @active)
    `);
    this.stmtPruneNodeStats = db.prepare(
      `DELETE FROM node_stats WHERE network = ? AND timestamp < ?`
    );
    this.stmtPeerPresence = db.prepare(
      `SELECT addr, services, last_seen, last_handshake FROM peers WHERE last_seen >= ?`
    );
    // Unspent staked commitments in the explorer index, split by delegation.
    this.stmtStakeCommitmentCounts = db.prepare(`
      SELECT COUNT(*) AS active, COALESCE(SUM(o.delegated), 0) AS delegated
      FROM outputs o
      LEFT JOIN inputs i ON i.prev_out = o.output_hash
      WHERE o.output_type = 'stake' AND i.prev_out IS NULL
    `);
  }

  insertBlock(block: Block): void {
    this.stmtInsertBlock.run({
      height: block.height,
      hash: block.hash,
      prev_hash: block.prev_hash,
      timestamp: block.timestamp,
      version: block.version,
      merkle_root: block.merkle_root,
      bits: block.bits,
      nonce: block.nonce,
      difficulty: block.difficulty,
      size: block.size,
      weight: block.weight,
      tx_count: block.tx_count,
      is_pos: block.is_pos ? 1 : 0,
      is_blsct: block.is_blsct ? 1 : 0,
      chainwork: block.chainwork,
    });
  }

  insertTransaction(tx: Transaction): void {
    this.stmtInsertTx.run({
      txid: tx.txid,
      block_height: tx.block_height,
      tx_index: tx.tx_index,
      version: tx.version,
      size: tx.size,
      vsize: tx.vsize,
      locktime: tx.locktime,
      is_coinbase: tx.is_coinbase ? 1 : 0,
      is_blsct: tx.is_blsct ? 1 : 0,
      input_count: tx.input_count,
      output_count: tx.output_count,
      has_token: tx.has_token ? 1 : 0,
      raw_json: tx.raw_json ?? null,
    });
  }

  insertOutput(output: Output): void {
    this.stmtInsertOutput.run({
      output_hash: output.output_hash,
      txid: output.txid,
      n: output.n,
      value_sat: output.value_sat ?? null,
      address: output.address ?? null,
      spending_key: output.spending_key ?? null,
      ephemeral_key: output.ephemeral_key ?? null,
      blinding_key: output.blinding_key ?? null,
      view_tag: output.view_tag ?? null,
      is_blsct: output.is_blsct ? 1 : 0,
      output_type: output.output_type ?? 'unknown',
      spk_type: output.spk_type ?? null,
      spk_hex: output.spk_hex ?? null,
      token_id: output.token_id ?? null,
      predicate: output.predicate ?? null,
      predicate_hex: output.predicate_hex ?? null,
      predicate_args_json:
        output.predicate_args && Object.keys(output.predicate_args).length > 0
          ? JSON.stringify(output.predicate_args)
          : null,
      delegated: output.delegated ? 1 : 0,
    });
  }

  insertInput(input: Input): void {
    this.stmtInsertInput.run({
      txid: input.txid,
      vin: input.vin,
      prev_out: input.prev_out,
      is_coinbase: input.is_coinbase ? 1 : 0,
    });
  }

  getSyncHeight(): number | null {
    const row = this.stmtGetSyncHeight.get() as
      | { value: string }
      | undefined;
    if (!row) return null;
    const parsed = parseInt(row.value, 10);
    return Number.isNaN(parsed) ? null : parsed;
  }

  setSyncHeight(height: number): void {
    this.stmtSetSyncHeight.run({ value: String(height) });
  }

  getSyncState(key: string): string | null {
    const row = this.stmtGetSyncState.get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setSyncState(key: string, value: string): void {
    this.stmtSetSyncState.run(key, value);
  }

  insertBscWnavBurn(row: BscWnavBurnInsert): void {
    this.stmtInsertBscWnavBurn.run({
      tx_hash: row.tx_hash,
      log_index: row.log_index,
      block_number: row.block_number,
      timestamp: row.timestamp,
      from_address: row.from_address,
      amount: row.amount,
      note: row.note,
    });
  }

  getNavioAuditMeta(): NavioAuditMetaRow | null {
    const row = this.stmtGetNavioAuditMeta.get() as
      | NavioAuditMetaRow
      | undefined;
    return row ?? null;
  }

  replaceNavioAuditData(
    meta: NavioAuditMetaRow,
    outgoing: NavioAuditOutgoingRow[],
    stakeEvents: NavioAuditStakeEventRow[] = [],
    awaiting: NavioAuditAwaitingRow[] = []
  ): void {
    const run = this.db.transaction(
      (
        m: NavioAuditMetaRow,
        rows: NavioAuditOutgoingRow[],
        stakes: NavioAuditStakeEventRow[],
        awaitingRows: NavioAuditAwaitingRow[]
      ) => {
        this.stmtDeleteAllNavioAuditAwaiting.run();
        for (const a of awaitingRows) {
          this.stmtInsertNavioAuditAwaiting.run({
            tx_hash: a.tx_hash,
            amount_sat: a.amount_sat,
            timestamp: a.timestamp,
            note: a.note,
          });
        }
        this.stmtDeleteAllNavioAuditOutgoing.run();
        for (const r of rows) {
          this.stmtInsertNavioAuditOutgoing.run({
            spend_tx_hash: r.spend_tx_hash,
            block_height: r.block_height,
            amount_sat: r.amount_sat,
            matched: r.matched ?? 1,
          });
        }
        this.stmtDeleteAllNavioAuditStakeEvents.run();
        for (const s of stakes) {
          this.stmtInsertNavioAuditStakeEvent.run({
            tx_hash: s.tx_hash,
            event_type: s.event_type,
            block_height: s.block_height,
            amount_sat: s.amount_sat,
          });
        }
        this.stmtUpsertNavioAuditMeta.run({
          balance_sat: m.balance_sat,
          earned_rewards_sat: m.earned_rewards_sat,
          synced_height: m.synced_height,
          chain_tip: m.chain_tip,
          error_message: m.error_message,
          updated_at: m.updated_at,
          settled_sat: m.settled_sat ?? "0",
          awaiting_sat: m.awaiting_sat ?? "0",
          unmatched_payout_sat: m.unmatched_payout_sat ?? "0",
          unmatched_payout_count: m.unmatched_payout_count ?? 0,
        });
      }
    );
    run(meta, outgoing, stakeEvents, awaiting);
  }

  listNavioAuditAwaiting(limit: number, offset: number): NavioAuditAwaitingRow[] {
    return this.stmtListNavioAuditAwaiting.all(limit, offset) as NavioAuditAwaitingRow[];
  }

  countNavioAuditAwaiting(): number {
    const row = this.stmtCountNavioAuditAwaiting.get() as { count: number } | undefined;
    return row?.count ?? 0;
  }

  /** Set of "txid:n" for every output the explorer classified as a stake. */
  stakeOutputKeys(): Set<string> {
    const rows = this.stmtListStakeOutputKeys.all() as { txid: string; n: number }[];
    return new Set(rows.map((r) => `${r.txid}:${r.n}`));
  }

  /** Txids that create a staked commitment (stakelock / re-stake). */
  stakeTxids(): Set<string> {
    const rows = this.stmtStakeTxids.all() as { txid: string }[];
    return new Set(rows.map((r) => r.txid));
  }

  /** Txids that spend a staked commitment (stakeunlock / re-stake). */
  unstakeTxids(): Set<string> {
    const rows = this.stmtUnstakeTxids.all() as { txid: string }[];
    return new Set(rows.map((r) => r.txid));
  }

  /** Coinbase reward txids above block 1 (staking-reward txs). */
  coinbaseRewardTxids(): Set<string> {
    const rows = this.stmtCoinbaseRewardTxids.all() as { txid: string }[];
    return new Set(rows.map((r) => r.txid));
  }

  /** wNAV→Navio burns (amount sats + timestamp + identity), oldest-first, for reconciliation. */
  bscWnavBurnsAsc(): { amount_sat: bigint; timestamp: number; tx_hash: string; note: string | null }[] {
    const rows = this.stmtBscWnavBurnsAsc.all() as {
      amount: string;
      timestamp: number;
      tx_hash: string;
      note: string | null;
    }[];
    return rows.map((r) => ({
      amount_sat: BigInt(r.amount),
      timestamp: r.timestamp,
      tx_hash: r.tx_hash,
      note: r.note,
    }));
  }

  /** Explicit BLSCT network fee (sats) per txid, from PAY_FEE outputs. */
  /** Block height → block unix timestamp (seconds), for every indexed block. */
  blockTimestampsByHeight(): Map<number, number> {
    const rows = this.stmtBlockTimestamps.all() as { height: number; timestamp: number }[];
    const m = new Map<number, number>();
    for (const r of rows) m.set(r.height, r.timestamp);
    return m;
  }

  feeSatByTxid(): Map<string, bigint> {
    const rows = this.stmtFeeByTxid.all() as { txid: string; fee: number | bigint }[];
    const m = new Map<string, bigint>();
    for (const r of rows) m.set(r.txid, BigInt(r.fee ?? 0));
    return m;
  }

  listNavioAuditStakeEvents(limit: number, offset: number): NavioAuditStakeEventRow[] {
    return this.stmtListNavioAuditStakeEvents.all(limit, offset) as NavioAuditStakeEventRow[];
  }

  countNavioAuditStakeEvents(): number {
    const row = this.stmtCountNavioAuditStakeEvents.get() as { count: number } | undefined;
    return row?.count ?? 0;
  }

  recordNavioAuditFailure(message: string): void {
    const now = Math.floor(Date.now() / 1000);
    const cur = this.getNavioAuditMeta();
    this.stmtUpsertNavioAuditMeta.run({
      balance_sat: cur?.balance_sat ?? "0",
      earned_rewards_sat: cur?.earned_rewards_sat ?? "0",
      synced_height: cur?.synced_height ?? 0,
      chain_tip: cur?.chain_tip ?? 0,
      error_message: message,
      updated_at: now,
      settled_sat: cur?.settled_sat ?? "0",
      awaiting_sat: cur?.awaiting_sat ?? "0",
      unmatched_payout_sat: cur?.unmatched_payout_sat ?? "0",
      unmatched_payout_count: cur?.unmatched_payout_count ?? 0,
    });
  }

  listNavioAuditOutgoing(limit: number, offset: number): NavioAuditOutgoingRow[] {
    return this.stmtListNavioAuditOutgoing.all(limit, offset) as NavioAuditOutgoingRow[];
  }

  countNavioAuditOutgoing(): number {
    const row = this.stmtCountNavioAuditOutgoing.get() as { count: number };
    return row?.count ?? 0;
  }

  getBlockByHeight(height: number): Block | undefined {
    const row = this.stmtGetBlockByHeight.get(height) as
      | Record<string, unknown>
      | undefined;
    return row ? this.rowToBlock(row) : undefined;
  }

  getBlockByHash(hash: string): Block | undefined {
    const row = this.stmtGetBlockByHash.get(hash) as
      | Record<string, unknown>
      | undefined;
    return row ? this.rowToBlock(row) : undefined;
  }

  deleteBlockAndRelated(height: number): void {
    const deleteAll = this.db.transaction((h: number) => {
      this.stmtDeleteOutputsByBlock.run(h);
      this.stmtDeleteInputsByBlock.run(h);
      this.stmtDeleteTxsByBlock.run(h);
      this.stmtDeleteBlockSupply.run(h);
      this.stmtDeleteBlock.run(h);
    });
    deleteAll(height);
  }

  upsertPeer(peer: Peer): void {
    const existing = this.stmtGetPeerByAddr.get(peer.addr) as
      | { id: number; first_seen: number }
      | undefined;

    if (existing) {
      const firstSeen =
        Number.isFinite(existing.first_seen) && existing.first_seen > 0
          ? Math.min(existing.first_seen, peer.first_seen)
          : peer.first_seen;

      this.stmtUpdatePeerById.run({
        id: existing.id,
        addr: peer.addr,
        subversion: peer.subversion,
        services: peer.services,
        country: peer.country ?? null,
        city: peer.city ?? null,
        lat: peer.lat ?? null,
        lon: peer.lon ?? null,
        last_seen: peer.last_seen,
        first_seen: firstSeen,
        last_handshake: peer.last_handshake ?? null,
      });
      return;
    }

    this.stmtUpsertPeer.run({
      id: peer.id,
      addr: peer.addr,
      subversion: peer.subversion,
      services: peer.services,
      country: peer.country ?? null,
      city: peer.city ?? null,
      lat: peer.lat ?? null,
      lon: peer.lon ?? null,
      last_seen: peer.last_seen,
      first_seen: peer.first_seen,
      last_handshake: peer.last_handshake ?? null,
    });
  }

  compactPeersByAddress(): void {
    this.stmtDedupePeersByAddr.run();
  }

  deletePeerByAddress(addr: string): void {
    this.stmtDeletePeerByAddr.run(addr);
  }

  deleteOldPeers(cutoff: number): void {
    this.stmtDeleteOldPeers.run(cutoff);
  }

  insertPricePoint(point: PriceHistoryPoint): void {
    this.stmtInsertPrice.run({
      timestamp: point.timestamp,
      price_usd: point.price_usd,
      price_btc: point.price_btc,
      volume_24h: point.volume_24h,
      market_cap: point.market_cap,
    });
  }

  getLatestPriceTimestamp(): number | null {
    const row = this.stmtGetLatestPriceTs.get() as
      | { timestamp: number }
      | undefined;
    return row?.timestamp ?? null;
  }

  getEarliestPriceTimestamp(): number | null {
    const row = this.stmtGetEarliestPriceTs.get() as
      | { timestamp: number }
      | undefined;
    return row?.timestamp ?? null;
  }

  getPriceCount(): number {
    const row = this.stmtGetPriceCount.get() as { count: number };
    return row.count;
  }

  insertBlockSupply(data: BlockSupply): void {
    this.stmtInsertBlockSupply.run({
      height: data.height,
      block_reward: data.block_reward,
      fees_burned: data.fees_burned,
      fees_collected: data.fees_collected,
      total_supply: data.total_supply,
    });
  }

  insertTokenCollection(token: TokenCollectionRecord): void {
    this.stmtInsertTokenCollection.run({
      token_id: token.token_id,
      token_type: token.token_type,
      public_key: token.public_key ?? null,
      max_supply: token.max_supply ?? null,
      metadata_json: token.metadata_json ?? null,
      create_txid: token.create_txid,
      create_output_hash: token.create_output_hash ?? null,
      create_height: token.create_height,
      create_timestamp: token.create_timestamp,
    });
  }

  insertNftItem(nft: NftItemRecord): void {
    this.stmtInsertNftItem.run({
      token_id: nft.token_id,
      nft_index: nft.nft_index,
      nft_id: nft.nft_id,
      metadata_json: nft.metadata_json ?? null,
      mint_txid: nft.mint_txid,
      mint_output_hash: nft.mint_output_hash ?? null,
      mint_height: nft.mint_height,
      mint_timestamp: nft.mint_timestamp,
    });
  }

  getBlockSupply(height: number): BlockSupply | undefined {
    return this.stmtGetBlockSupply.get(height) as BlockSupply | undefined;
  }

  getLatestSupply(): BlockSupply | undefined {
    return this.stmtGetLatestSupply.get() as BlockSupply | undefined;
  }

  getTotalBurned(): number {
    const row = this.stmtGetTotalBurned.get() as { total_burned: number };
    return row.total_burned;
  }

  deleteBlockSupply(height: number): void {
    this.stmtDeleteBlockSupply.run(height);
  }

  /**
   * Delete all indexed data from a given height upwards (inclusive).
   * If no height is given (or 0), wipes all block data entirely.
   * Peers and price_history are left intact.
   */
  reindexFrom(fromHeight: number): void {
    const run = this.db.transaction((h: number) => {
      if (h <= 0) {
        // Full wipe
        this.db.exec(`DELETE FROM nft_items`);
        this.db.exec(`DELETE FROM token_collections`);
        this.db.exec(`DELETE FROM inputs`);
        this.db.exec(`DELETE FROM outputs`);
        this.db.exec(`DELETE FROM transactions`);
        this.db.exec(`DELETE FROM block_supply`);
        this.db.exec(`DELETE FROM blocks`);
        this.db.exec(`DELETE FROM sync_state`);
      } else {
        // Partial wipe from height h upwards
        this.db.exec(`DELETE FROM nft_items WHERE mint_height >= ${h}`);
        this.db.exec(`DELETE FROM token_collections WHERE create_height >= ${h}`);
        this.db.exec(`
          DELETE FROM inputs WHERE txid IN (
            SELECT txid FROM transactions WHERE block_height >= ${h}
          )
        `);
        this.db.exec(`
          DELETE FROM outputs WHERE txid IN (
            SELECT txid FROM transactions WHERE block_height >= ${h}
          )
        `);
        this.db.exec(`DELETE FROM transactions WHERE block_height >= ${h}`);
        this.db.exec(`DELETE FROM block_supply WHERE height >= ${h}`);
        this.db.exec(`DELETE FROM blocks WHERE height >= ${h}`);
        // Set sync height to one below the target so the poller resumes there
        const newHeight = h - 1;
        this.setSyncHeight(newHeight >= 0 ? newHeight : 0);
      }
    });
    run(fromHeight);
  }

  insertBlockBatch(
    block: Block,
    transactions: Transaction[],
    outputs: Output[],
    inputs: Input[],
    tokenCollections: TokenCollectionRecord[] = [],
    nftItems: NftItemRecord[] = []
  ): void {
    const batchInsert = this.db.transaction(() => {
      this.insertBlock(block);
      for (const tx of transactions) {
        this.insertTransaction(tx);
      }
      for (const out of outputs) {
        this.insertOutput(out);
      }
      for (const inp of inputs) {
        this.insertInput(inp);
      }
      for (const token of tokenCollections) {
        this.insertTokenCollection(token);
      }
      for (const nft of nftItems) {
        this.insertNftItem(nft);
      }
    });
    batchInsert();
  }

  private rowToBlock(row: Record<string, unknown>): Block {
    return {
      height: row.height as number,
      hash: row.hash as string,
      prev_hash: row.prev_hash as string,
      timestamp: row.timestamp as number,
      version: row.version as number,
      merkle_root: row.merkle_root as string,
      bits: row.bits as string,
      nonce: row.nonce as number,
      difficulty: row.difficulty as number,
      size: row.size as number,
      weight: row.weight as number,
      tx_count: row.tx_count as number,
      is_pos: (row.is_pos as number) === 1,
      is_blsct: (row.is_blsct as number) === 1,
      chainwork: row.chainwork as string,
    };
  }

  // --- p2pmsg / P2P overlay stats ------------------------------------------

  /** Persist one p2pmsg snapshot, then prune rows older than ~30 days. */
  insertP2pmsgSnapshot(snapshot: P2pmsgSnapshotInsert): void {
    this.stmtInsertP2pmsg.run({
      timestamp: snapshot.timestamp,
      network: snapshot.network,
      enabled: snapshot.enabled,
      relay_capable_peers: snapshot.relay_capable_peers,
      total_peers: snapshot.total_peers,
      agg_available: snapshot.agg_available,
      agg_extra_fee_per_candidate: snapshot.agg_extra_fee_per_candidate,
      orders_count: snapshot.orders_count,
      orders_bytes: snapshot.orders_bytes,
      rfqs_count: snapshot.rfqs_count,
      pings_received: snapshot.pings_received,
      identity_pubkey: snapshot.identity_pubkey,
      inbox_pubkey: snapshot.inbox_pubkey,
    });
    const cutoff = snapshot.timestamp - 30 * 24 * 60 * 60;
    this.stmtPruneP2pmsg.run(snapshot.network, cutoff);
  }

  /** Persist one staked-set snapshot and prune samples older than two years. */
  insertStakingSnapshot(snapshot: StakingSnapshotInsert): void {
    this.stmtInsertStakingStats.run(snapshot);
    const cutoff = snapshot.timestamp - 2 * 365 * 24 * 60 * 60;
    this.stmtPruneStakingStats.run(snapshot.network, cutoff);
  }

  /** Persist one node-count snapshot and prune samples older than two years. */
  insertNodeSnapshot(snapshot: NodeSnapshotInsert): void {
    this.stmtInsertNodeStats.run(snapshot);
    const cutoff = snapshot.timestamp - 2 * 365 * 24 * 60 * 60;
    this.stmtPruneNodeStats.run(snapshot.network, cutoff);
  }

  /** Minimal per-peer presence fields used to count nodes, seen since `sinceTs`. */
  peerPresence(sinceTs: number): {
    addr: string;
    services: string | null;
    last_seen: number;
    last_handshake: number | null;
  }[] {
    return this.stmtPeerPresence.all(sinceTs) as {
      addr: string;
      services: string | null;
      last_seen: number;
      last_handshake: number | null;
    }[];
  }

  /** Unspent staked commitments (total / delegated) as seen by the index. */
  stakeCommitmentCounts(): { active: number; delegated: number } {
    const row = this.stmtStakeCommitmentCounts.get() as
      | { active: number; delegated: number }
      | undefined;
    return { active: row?.active ?? 0, delegated: row?.delegated ?? 0 };
  }

  /** Latest snapshot for a network, or undefined when none recorded. */
  latestP2pmsgStats(
    network: string
  ): Record<string, unknown> | undefined {
    return this.stmtLatestP2pmsg.get(network) as
      | Record<string, unknown>
      | undefined;
  }

  /** Snapshot at or before a timestamp (for trend comparisons). */
  p2pmsgStatsAtOrBefore(
    network: string,
    timestamp: number
  ): Record<string, unknown> | undefined {
    return this.stmtP2pmsgAtOrBefore.get(network, timestamp) as
      | Record<string, unknown>
      | undefined;
  }

  /** All snapshots for a network at or after `sinceTs`, ascending. */
  p2pmsgHistory(network: string, sinceTs: number): Record<string, unknown>[] {
    return this.stmtP2pmsgHistory.all(network, sinceTs) as Record<
      string,
      unknown
    >[];
  }
}
