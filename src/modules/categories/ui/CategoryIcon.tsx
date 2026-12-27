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
} from 'lucide-react'

interface CategoryIconGlyphProps {
  name: string
  size?: number
  strokeWidth?: number
}

export function CategoryIconGlyph({
  name,
  size = 18,
  strokeWidth = 2,
}: CategoryIconGlyphProps) {
  switch ((name ?? '').trim().toLowerCase()) {
    case 'utensils':
      return <Utensils size={size} strokeWidth={strokeWidth} />
    case 'car':
      return <Car size={size} strokeWidth={strokeWidth} />
    case 'shopping-bag':
      return <ShoppingBag size={size} strokeWidth={strokeWidth} />
    case 'shopping-cart':
      return <ShoppingCart size={size} strokeWidth={strokeWidth} />
    case 'arrow-right-left':
      return <ArrowRightLeft size={size} strokeWidth={strokeWidth} />
    case 'arrow-down-left':
      return <ArrowDownLeft size={size} strokeWidth={strokeWidth} />
    case 'wallet':
      return <Wallet size={size} strokeWidth={strokeWidth} />
    case 'layers':
      return <Layers size={size} strokeWidth={strokeWidth} />
    case 'help-circle':
      return <HelpCircle size={size} strokeWidth={strokeWidth} />
    case 'briefcase':
      return <Briefcase size={size} strokeWidth={strokeWidth} />
    case 'banknote':
      return <Banknote size={size} strokeWidth={strokeWidth} />
    case 'laptop':
      return <Laptop size={size} strokeWidth={strokeWidth} />
    case 'coffee':
      return <Coffee size={size} strokeWidth={strokeWidth} />
    case 'bus':
      return <Bus size={size} strokeWidth={strokeWidth} />
    case 'home':
      return <Home size={size} strokeWidth={strokeWidth} />
    case 'wifi':
      return <Wifi size={size} strokeWidth={strokeWidth} />
    case 'clapperboard':
      return <Clapperboard size={size} strokeWidth={strokeWidth} />
    case 'heart-pulse':
      return <HeartPulse size={size} strokeWidth={strokeWidth} />
    case 'circle-ellipsis':
      return <CircleEllipsis size={size} strokeWidth={strokeWidth} />
    case 'dumbbell':
      return <Dumbbell size={size} strokeWidth={strokeWidth} />
    case 'smartphone':
      return <Smartphone size={size} strokeWidth={strokeWidth} />
    case 'gift':
      return <Gift size={size} strokeWidth={strokeWidth} />
    case 'plane':
      return <Plane size={size} strokeWidth={strokeWidth} />
    case 'sparkles':
      return <Sparkles size={size} strokeWidth={strokeWidth} />
    case 'piggy-bank':
      return <PiggyBank size={size} strokeWidth={strokeWidth} />
    default:
      return <Tag size={size} strokeWidth={strokeWidth} />
  }
}

interface CategoryIconProps {
  name: string
  color: string
  size?: number
}

export function CategoryIcon({ name, color, size = 18 }: CategoryIconProps) {
  return (
    <span
      className="flex h-10 w-10 items-center justify-center rounded-full"
      style={{ backgroundColor: `${color}22`, color }}
    >
      <CategoryIconGlyph name={name} size={size} strokeWidth={2.2} />
    </span>
  )
}
