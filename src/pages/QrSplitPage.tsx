/**
 * Карта файла:
 * - QrSplitPage — вкладка «QR и Сплит» с двумя табами: «Мой QR» и «Сплит чека»
 * - QrDraft — черновик суммы/примечания для перехода из сплита в генератор QR
 */

import { useState } from 'react'
import { MyQrTab } from '@/modules/qr'
import { SplitReceiptTab } from '@/modules/split'
import { scrollAppToTop } from '@/shared/lib/appScroll'
import { PageShell } from '@/shared/ui/PageShell'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'

export interface QrDraft {
  amount?: number
  comment?: string
  key: number
}

type QrSplitTab = 'qr' | 'split'

const TAB_OPTIONS: ReadonlyArray<{ value: QrSplitTab; label: string }> = [
  { value: 'qr', label: 'Мой QR' },
  { value: 'split', label: 'Сплит чека' },
]

export function QrSplitPage() {
  const [tab, setTab] = useState<QrSplitTab>('qr')
  const [draft, setDraft] = useState<QrDraft>({ key: 0 })

  const showQrForAmount = (amount: number, comment?: string) => {
    setDraft({ amount, comment, key: Date.now() })
    setTab('qr')
    scrollAppToTop()
  }

  return (
    <PageShell>
      <header className="mb-5 pr-24">
        <h1 className="text-[28px] font-bold tracking-tight">QR и Сплит</h1>
      </header>

      <SegmentedControl value={tab} options={TAB_OPTIONS} onChange={setTab} />

      <div className="mt-5">
        <div className={tab === 'qr' ? 'block' : 'hidden'}>
          <MyQrTab
            draft={draft}
            onBackToSplit={() => {
              setTab('split')
              scrollAppToTop()
            }}
          />
        </div>
        <div className={tab === 'split' ? 'block' : 'hidden'}>
          <SplitReceiptTab onShowQr={showQrForAmount} />
        </div>
      </div>
    </PageShell>
  )
}
