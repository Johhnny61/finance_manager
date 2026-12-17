import { Loader2 } from 'lucide-react'

interface LoadingScreenProps {
  label?: string
}

export function LoadingScreen({ label = 'Загрузка…' }: LoadingScreenProps) {
  return (
    <div className="flex min-h-[100svh] w-full flex-col items-center justify-center gap-4 bg-black px-6">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-900 text-[22px] font-bold tracking-tight text-white">
        С
      </div>
      <div className="flex items-center gap-2 text-[14px] font-medium text-zinc-500">
        <Loader2 size={16} className="animate-spin" />
        {label}
      </div>
    </div>
  )
}
