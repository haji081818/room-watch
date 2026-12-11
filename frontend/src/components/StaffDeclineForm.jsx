import { useEffect, useId, useRef } from 'react'

function StaffDeclineForm({ value, onChange, onCancel, onSubmit, disabled }) {
  const reasonId = useId()
  const textareaRef = useRef(null)

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  return (
    <form className="staff-decline-form" onSubmit={onSubmit}>
      <label htmlFor={reasonId}>
        Reason for declining <span>(required; shown to requester)</span>
      </label>
      <textarea
        ref={textareaRef}
        id={reasonId}
        value={value}
        onChange={onChange}
        disabled={disabled}
        maxLength={500}
        rows={3}
        required
      />
      <div className="staff-decline-form-footer">
        <span>{value.length}/500</span>
        <div className="staff-decline-form-actions">
          <button
            type="button"
            className="staff-button staff-button-secondary"
            disabled={disabled}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="staff-button staff-button-danger"
            disabled={disabled || !value.trim()}
          >
            {disabled ? 'Declining…' : 'Decline request'}
          </button>
        </div>
      </div>
    </form>
  )
}

export default StaffDeclineForm
