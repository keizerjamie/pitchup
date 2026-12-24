'use client'

interface Props {
  label: string
  confirmMessage: string
  action: () => Promise<void>
}

export default function DeleteButton({ label, confirmMessage, action }: Props) {
  return (
    <form
      action={async () => {
        if (confirm(confirmMessage)) await action()
      }}
    >
      <button
        type="submit"
        className="w-full py-3 rounded-xl font-semibold active:scale-[0.98] transition text-sm"
        style={{ color: 'var(--chip-red-fg)', border: '1px solid var(--panel-red-border)', background: 'var(--panel-red-bg)' }}
      >
        {label}
      </button>
    </form>
  )
}
