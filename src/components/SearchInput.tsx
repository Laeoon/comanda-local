import type { RefObject } from 'react';
import { IconSearch } from './Icons';

interface SearchInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  onFocus?: () => void;
  onBlur?: () => void;
  ariaLabel?: string;
}

export function SearchInput({
  id,
  value,
  onChange,
  placeholder,
  inputRef,
  onFocus,
  onBlur,
  ariaLabel,
}: SearchInputProps) {
  const handleClear = () => {
    onChange('');
    inputRef?.current?.focus();
  };

  return (
    <div className="search-field">
      <span className="search-field-icon">
        <IconSearch size={19} />
      </span>
      <input
        ref={inputRef}
        id={id}
        type="search"
        inputMode="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="search-field-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
      />
      {value.length > 0 && (
        <button
          type="button"
          id={`${id}-clear`}
          className="search-clear-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClear}
          aria-label="Limpiar búsqueda"
        >
          ×
        </button>
      )}
    </div>
  );
}
