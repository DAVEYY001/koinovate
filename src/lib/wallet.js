import { supabaseAdmin } from './supabase'

// Get a user's wallet balances
export async function getWallet(userId) {
  const { data, error } = await supabaseAdmin
    .from('wallets')
    .select('*')
    .eq('user_id', userId)
    .single()

  if (error) throw new Error(`Wallet fetch failed: ${error.message}`)
  return data
}

// Credit a wallet (safely, server-side only)
export async function creditWallet({ userId, amount, walletType = 'total', type, description, metadata = {} }) {
  // 1. Get current balance
  const wallet = await getWallet(userId)
  const balanceBefore = walletType === 'total'
    ? wallet.total_balance
    : walletType === 'revenue_share'
    ? wallet.revenue_share_balance
    : wallet.ai_trade_balance

  // 2. Use the safe SQL function
  const { error: creditError } = await supabaseAdmin.rpc('credit_wallet', {
    p_user_id:     userId,
    p_amount:      amount,
    p_wallet_type: walletType,
  })
  if (creditError) throw new Error(`Credit failed: ${creditError.message}`)

  // 3. Log the transaction
  const { error: txError } = await supabaseAdmin
    .from('transactions')
    .insert({
      user_id:        userId,
      type,
      wallet_type:    walletType,
      amount,
      balance_before: balanceBefore,
      balance_after:  balanceBefore + amount,
      status:         'completed',
      description,
      metadata,
    })
  if (txError) console.error('Transaction log failed:', txError.message)

  return { success: true, newBalance: balanceBefore + amount }
}

// Debit a wallet (with balance check)
export async function debitWallet({ userId, amount, walletType = 'total', type, description, metadata = {} }) {
  const wallet = await getWallet(userId)
  const balanceBefore = walletType === 'total'
    ? wallet.total_balance
    : walletType === 'revenue_share'
    ? wallet.revenue_share_balance
    : wallet.ai_trade_balance

  if (balanceBefore < amount) {
    return { success: false, error: 'Insufficient balance' }
  }

  const { data: success, error } = await supabaseAdmin.rpc('debit_wallet', {
    p_user_id:     userId,
    p_amount:      amount,
    p_wallet_type: walletType,
  })
  if (error || !success) throw new Error('Debit failed')

  await supabaseAdmin.from('transactions').insert({
    user_id:        userId,
    type,
    wallet_type:    walletType,
    amount,
    balance_before: balanceBefore,
    balance_after:  balanceBefore - amount,
    status:         'completed',
    description,
    metadata,
  })

  return { success: true, newBalance: balanceBefore - amount }
}