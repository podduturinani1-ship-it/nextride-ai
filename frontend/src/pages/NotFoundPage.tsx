import { Link } from 'react-router-dom'
import { Button } from '../components/common/Button'

export function NotFoundPage() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 text-center">
      <p className="font-mono text-xs text-[#85858b] tabular-nums">404</p>
      <h1 className="mt-2 text-2xl font-medium tracking-tight text-[#ededed]">Page not found</h1>
      <p className="mt-2 text-sm text-[#a1a1a6]">
        The page you are looking for does not exist or has moved.
      </p>
      <Link to="/" className="mt-6">
        <Button>Return home</Button>
      </Link>
    </div>
  )
}
