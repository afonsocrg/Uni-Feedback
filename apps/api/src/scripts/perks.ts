/**
 * Perks admin (perks D45). Dry run unless --apply.
 *
 * Usage:
 *   pnpm tsx src/scripts/perks.ts create-redeemer --partner <slug> --label "Loja Campo Grande" [--apply]
 *   pnpm tsx src/scripts/perks.ts revoke-redeemer --id <redeemer id> [--apply]
 *   pnpm tsx src/scripts/perks.ts import-codes --promotion <id> --file codes.csv [--apply]
 *
 * create-redeemer prints the partner's validation link ONCE: only its hash is
 * stored. Send it to the partner, never keep it in a file.
 * import-codes reads one code per line (first column of a CSV), skips codes
 * already listed and reports how many are free.
 *
 * Environment: src/scripts/.env if it exists, else api/.env. Needs
 * DATABASE_URL and WEBSITE_URL (for the link). For production, point
 * DATABASE_URL at prod through an SSH tunnel, as for sendCampaign.ts.
 */

import { config } from 'dotenv'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const scriptsEnvPath = resolve(__dirname, '.env')
if (existsSync(scriptsEnvPath)) config({ path: scriptsEnvPath })
else config()

import { DatabaseContext, perks } from '@uni-feedback/db'
import * as schema from '@uni-feedback/db/schema'
import { drizzle } from 'drizzle-orm/postgres-js'
import { parseArgs } from 'node:util'
import postgres from 'postgres'

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    partner: { type: 'string' },
    label: { type: 'string' },
    id: { type: 'string' },
    promotion: { type: 'string' },
    file: { type: 'string' },
    apply: { type: 'boolean', default: false }
  }
})

function usage(): never {
  console.log(
    readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]
  )
  process.exit(1)
}

async function run() {
  const [command] = positionals
  const apply = args.apply
  if (!apply) console.log('Dry run: nothing is written. Add --apply.\n')

  if (command === 'create-redeemer') {
    if (!args.partner || !args.label) usage()
    if (!apply) {
      console.log(
        `Would create a validation link for "${args.partner}", labelled "${args.label}".`
      )
      return
    }
    const websiteUrl = process.env.WEBSITE_URL
    if (!websiteUrl) throw new Error('WEBSITE_URL is not set')
    const { partner, redeemer, secret } = await perks.createRedeemer(
      args.partner,
      args.label
    )
    console.log(
      `Redeemer ${redeemer.id} for ${partner.name} (${redeemer.label}).`
    )
    console.log('\nValidation link (shown once, send it to the partner):\n')
    console.log(`  ${perks.validationLink(websiteUrl, secret)}\n`)
    return
  }

  if (command === 'revoke-redeemer') {
    const id = Number(args.id)
    if (!Number.isInteger(id)) usage()
    if (!apply) {
      console.log(`Would revoke redeemer ${id}.`)
      return
    }
    const redeemer = await perks.revokeRedeemer(id)
    console.log(
      `Redeemer ${redeemer.id} (${redeemer.label}) revoked at ${redeemer.revokedAt?.toISOString()}.`
    )
    return
  }

  if (command === 'import-codes') {
    const promotionId = Number(args.promotion)
    if (!Number.isInteger(promotionId) || !args.file) usage()
    const codes = perks.parsePartnerCodes(readFileSync(args.file, 'utf8'))
    const result = await perks.importPartnerCodes(promotionId, codes, { apply })
    console.log(`${result.title}: ${codes.length} codes in the file.`)
    console.log(`  ${apply ? 'Added' : 'Would add'}: ${result.added}`)
    console.log(`  Already listed (skipped): ${result.alreadyListed}`)
    console.log(`  Free codes now: ${result.free}`)
    return
  }

  usage()
}

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is not set')
const client = postgres(databaseUrl, { max: 1 })
DatabaseContext.run(drizzle(client, { schema }), run)
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => client.end())
