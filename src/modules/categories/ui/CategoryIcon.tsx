import {
  ArrowDownLeft,
  ArrowRightLeft,
  Banknote,
  Briefcase,
  Bus,
  Car,
  CircleEllipsis,
  Clapperboard,
  Coffee,
  HeartPulse,
  HelpCircle,
  Home,
  Laptop,
  Layers,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Utensils,
  Wallet,
  Wifi,
  type LucideIcon,
} from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  utensils: Utensils,
  car: Car,
  'shopping-bag': ShoppingBag,
  'shopping-cart': ShoppingCart,
  'arrow-right-left': ArrowRightLeft,
  'arrow-down-left': ArrowDownLeft,
  wallet: Wallet,
  tag: Tag,
  layers: Layers,
  'help-circle': HelpCircle,
  briefcase: Briefcase,
  banknote: Banknote,
  laptop: Laptop,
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
  const normalized = (name ?? '').trim().toLowerCase()
  const Icon = ICONS[normalized] ?? Tag

  return (
    <span
      className="flex h-10 w-10 items-center justify-center rounded-full"
      style={{ backgroundColor: `${color}22`, color }}
    >
      <Icon size={size} strokeWidth={2.2} />
    </span>
  )
}
