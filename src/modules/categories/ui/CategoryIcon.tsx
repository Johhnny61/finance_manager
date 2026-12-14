import {
  Banknote,
  Bus,
  CircleEllipsis,
  Clapperboard,
  Coffee,
  HeartPulse,
  Home,
  Laptop,
  ShoppingCart,
  Wifi,
  type LucideIcon,
} from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  banknote: Banknote,
  laptop: Laptop,
  'shopping-cart': ShoppingCart,
  coffee: Coffee,
  bus: Bus,
  home: Home,
  wifi: Wifi,
  clapperboard: Clapperboard,
  'heart-pulse': HeartPulse,
  'circle-ellipsis': CircleEllipsis,
}

interface CategoryIconProps {
  name: string
  color: string
  size?: number
}

export function CategoryIcon({ name, color, size = 18 }: CategoryIconProps) {
  const Icon = ICONS[name] ?? CircleEllipsis

  return (
    <span
      className="flex h-10 w-10 items-center justify-center rounded-full"
      style={{ backgroundColor: `${color}22`, color }}
    >
      <Icon size={size} strokeWidth={2.2} />
    </span>
  )
}
