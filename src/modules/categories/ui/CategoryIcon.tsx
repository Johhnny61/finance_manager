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
  Dumbbell,
  Gift,
  HeartPulse,
  HelpCircle,
  Home,
  Laptop,
  Layers,
  PiggyBank,
  Plane,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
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
  dumbbell: Dumbbell,
  smartphone: Smartphone,
  gift: Gift,
  plane: Plane,
  sparkles: Sparkles,
  'piggy-bank': PiggyBank,
}

export interface CategoryIconChoice {
  name: string
  label: string
}

/** Набор иконок для выбора при создании пользовательской категории. */
export const CATEGORY_ICON_CHOICES: readonly CategoryIconChoice[] = [
  { name: 'utensils', label: 'Еда' },
  { name: 'coffee', label: 'Кофе' },
  { name: 'shopping-bag', label: 'Покупки' },
  { name: 'car', label: 'Машина' },
  { name: 'plane', label: 'Путешествия' },
  { name: 'home', label: 'Дом' },
  { name: 'smartphone', label: 'Связь' },
  { name: 'heart-pulse', label: 'Здоровье' },
  { name: 'dumbbell', label: 'Спорт' },
  { name: 'gift', label: 'Подарки' },
  { name: 'sparkles', label: 'Красота' },
  { name: 'briefcase', label: 'Работа' },
  { name: 'wallet', label: 'Финансы' },
  { name: 'banknote', label: 'Доход' },
  { name: 'clapperboard', label: 'Развлечения' },
  { name: 'tag', label: 'Другое' },
]

export function getCategoryIcon(name: string): LucideIcon {
  return ICONS[(name ?? '').trim().toLowerCase()] ?? Tag
}

interface CategoryIconProps {
  name: string
  color: string
  size?: number
}

export function CategoryIcon({ name, color, size = 18 }: CategoryIconProps) {
  const Icon = getCategoryIcon(name)

  return (
    <span
      className="flex h-10 w-10 items-center justify-center rounded-full"
      style={{ backgroundColor: `${color}22`, color }}
    >
      <Icon size={size} strokeWidth={2.2} />
    </span>
  )
}
