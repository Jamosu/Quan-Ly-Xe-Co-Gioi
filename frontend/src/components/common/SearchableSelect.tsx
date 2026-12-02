import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Plus, Trash2, X } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  subLabel?: string;
  count?: number;
  countUnit?: string;
  disabled?: boolean;
  title?: string;
}

interface SearchableSelectBaseProps {
  ariaLabel?: string;
  options: (SelectOption | string)[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  appearance?: 'default' | 'cell' | 'form';
  inputId?: string;
  title?: string;
  required?: boolean;
  allowCustomInput?: boolean;
  selectOnTab?: boolean;
  icon?: React.ReactNode;
  heightClass?: string;
  roundedClass?: string;
  bgClass?: string;
  textSizeClass?: string;
  paddingClass?: string;
  emptyOptionLabel?: string;
  emptyValue?: string;
  clearable?: boolean;
  onDeleteOption?: (value: string, e: React.MouseEvent) => void;
  onAddOption?: (newVal: string) => void;
}

type SearchableSelectProps = SearchableSelectBaseProps & (
  | { multiple?: false; value: string; onChange: (value: string) => void }
  | { multiple: true; value: string[]; onChange: (value: string[]) => void }
);

/**
 * SearchableSelect Component (Combo-box: Input Text + Searchable Dropdown)
 * Cho phép người dùng vừa gõ text tìm kiếm nhanh (Select Text / Autocomplete),
 * vừa chọn từ danh sách dropdown gợi ý trực tiếp.
 * Hỗ trợ phím mũi tên Lên/Xuống, Enter, Esc và Highlight từ khóa tìm kiếm.
 */
export const SearchableSelect: React.FC<SearchableSelectProps> = (props) => {
  const {
    options,
    placeholder = props.emptyOptionLabel?.startsWith('Tất cả') ? props.emptyOptionLabel : '-- Gõ tìm kiếm hoặc chọn --',
    disabled = false,
    className = '',
    ariaLabel,
    inputClassName = '',
    appearance = 'default',
    allowCustomInput = false,
    icon,
    heightClass = 'h-9',
    roundedClass = 'rounded-xl',
    bgClass = 'bg-slate-50',
    textSizeClass = 'text-xs',
    paddingClass = '',
    emptyOptionLabel = '-- Bỏ trống --',
    emptyValue = 'ALL',
    clearable = true,
    onDeleteOption,
    onAddOption,
  } = props;
  const value = typeof props.value === 'string' ? props.value : '';
  const formControl = appearance === 'form';
  const listboxId = useId();
  const selectedValues = props.multiple ? props.value : [props.value];
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [focused, setFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    right: number;
    width: number;
    minWidth: number;
    maxWidth: number;
    alignRight: boolean;
    placeUp: boolean;
  }>({
    top: 0,
    left: 0,
    right: 0,
    width: 0,
    minWidth: 0,
    maxWidth: 0,
    alignRight: false,
    placeUp: false,
  });

  // Calculate dropdown coordinates relative to viewport
  const updatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeUp = spaceBelow < 280 && rect.top > (formControl ? spaceBelow : 280);

    const viewportWidth = window.innerWidth;
    const triggerWidth = rect.width;

    // Chiều rộng tối thiểu: tối thiểu bằng ô input hoặc 340px để hiển thị đầy đủ data dài
    const idealMinWidth = Math.max(triggerWidth, 340);

    // Kiểm tra khoảng trống 2 bên mép màn hình
    const spaceToRight = viewportWidth - rect.left - 16;
    const spaceToLeft = rect.right - 16;

    // Tự động canh theo lề phải nếu lề phải màn hình hẹp hơn
    const alignRight = spaceToRight < idealMinWidth && spaceToLeft > spaceToRight;

    const maxAvailableWidth = alignRight ? spaceToLeft : spaceToRight;
    // Cho phép menu mở rộng tối đa lên đến 700px để thấy trọn vẹn toàn bộ data
    const maxWidth = Math.max(triggerWidth, Math.min(maxAvailableWidth, 700));
    const minWidth = Math.min(idealMinWidth, maxWidth);

    setCoords({
      top: placeUp ? rect.top : rect.bottom + 4,
      left: Math.max(12, rect.left),
      right: Math.max(12, viewportWidth - rect.right),
      width: triggerWidth,
      minWidth: Math.max(triggerWidth, minWidth),
      maxWidth: Math.max(triggerWidth, maxWidth),
      alignRight,
      placeUp,
    });
  }, [formControl]);

  // Compute position immediately before browser paint
  useLayoutEffect(() => {
    if (isOpen) {
      updatePosition();
      const handleScrollOrResize = () => {
        updatePosition();
      };
      window.addEventListener('scroll', handleScrollOrResize, true);
      window.addEventListener('resize', handleScrollOrResize);
      return () => {
        window.removeEventListener('scroll', handleScrollOrResize, true);
        window.removeEventListener('resize', handleScrollOrResize);
      };
    }
  }, [isOpen, updatePosition]);

  // Normalize options to SelectOption format & strictly deduplicate by value
  const normalizedOptions: SelectOption[] = React.useMemo(() => {
    const map = new Map<string, SelectOption>();
    options.forEach((opt) => {
      const item: SelectOption = typeof opt === 'string' ? { value: opt, label: opt } : opt;
      if (item && item.value !== undefined && !map.has(item.value)) {
        map.set(item.value, item);
      }
    });
    return Array.from(map.values());
  }, [options]);

  // Find label of currently selected value
  const selectedOption = normalizedOptions.find((opt) => opt.value === value);
  const isDefaultEmptyValue =
    value === '' ||
    value === 'ALL' ||
    value === emptyValue;

  const displayLabel = formControl ? selectedOption?.label || '' : props.multiple
    ? normalizedOptions.filter((option) => selectedValues.includes(option.value)).map((option) => option.label).join(', ')
    : !isDefaultEmptyValue && selectedOption
    ? selectedOption.label
    : !isDefaultEmptyValue && value !== undefined && value !== null
    ? value
    : '';

  const effectiveEmptyLabel = emptyOptionLabel || '-- Bỏ trống --';

  // Filter options by search term
  const filteredOptions = React.useMemo(() => {
    const listWithoutEmpty = formControl ? normalizedOptions : normalizedOptions.filter(
      (opt) => opt.value !== '' && opt.value !== 'ALL' && opt.value !== emptyValue
    );
    const term = (isTyping ? searchTerm : '').toLowerCase().trim();
    if (!term) return listWithoutEmpty;
    return listWithoutEmpty.filter(
      (opt) =>
        (opt.label ? String(opt.label).toLowerCase().includes(term) : false) ||
        (opt.value ? String(opt.value).toLowerCase().includes(term) : false) ||
        (opt.subLabel ? String(opt.subLabel).toLowerCase().includes(term) : false) ||
        (opt.count !== undefined && String(opt.count).includes(term)) ||
        (opt.title ? String(opt.title).toLowerCase().includes(term) : false)
    );
  }, [normalizedOptions, searchTerm, isTyping, emptyValue, formControl]);

  useLayoutEffect(() => {
    if (formControl) inputRef.current?.setCustomValidity(props.required && (!value || !selectedOption)
      ? 'Vui lòng chọn một mục trong danh sách.'
      : '');
  }, [formControl, props.required, value, selectedOption]);

  // Handle clicking outside to close
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setIsOpen(false);
        setIsTyping(false);
        setSearchTerm('');
        setHighlightedIndex(-1);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleSelect = (val: string) => {
    if (formControl && inputRef.current?.matches(':disabled')) return;
    if (props.multiple === true) {
      props.onChange(val === emptyValue ? [] : props.value.includes(val) ? props.value.filter((item) => item !== val) : [...props.value, val]);
    } else props.onChange(val);
    setIsTyping(false);
    setSearchTerm('');
    setHighlightedIndex(-1);
    if (!props.multiple) setIsOpen(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setIsTyping(true);
    setSearchTerm(val);
    setHighlightedIndex(-1);
    if (allowCustomInput && props.multiple !== true) {
      props.onChange(val);
    } else if (appearance === 'cell' && val === '' && props.multiple !== true) {
      props.onChange(emptyValue);
    }
    if (!isOpen) {
      updatePosition();
      setIsOpen(true);
    }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const clearVal = emptyValue === 'ALL' && allowCustomInput ? '' : emptyValue !== undefined ? emptyValue : '';
    if (props.multiple === true) props.onChange([]); else props.onChange(clearVal);
    setIsTyping(false);
    setSearchTerm('');
    setHighlightedIndex(-1);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    setIsOpen(false);
  };

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled || e.nativeEvent.isComposing) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        updatePosition();
        setIsOpen(true);
      } else {
        setHighlightedIndex((prev) => (prev < filteredOptions.length - 1 ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (isOpen) {
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : filteredOptions.length - 1));
      }
    } else if (e.key === 'Enter') {
      if (formControl && !isOpen) return;
      e.preventDefault();
      if (isOpen) {
        if (highlightedIndex >= 0 && filteredOptions[highlightedIndex]) {
          const opt = filteredOptions[highlightedIndex];
          if (!opt.disabled) handleSelect(opt.value);
        } else if (filteredOptions.length > 0 && isTyping && searchTerm.trim() !== '') {
          const firstNonDisabled = filteredOptions.find((o) => !o.disabled);
          if (firstNonDisabled) handleSelect(firstNonDisabled.value);
        } else if (allowCustomInput && searchTerm.trim() !== '') {
          handleSelect(searchTerm.trim());
        }
      } else {
        updatePosition();
        setIsOpen(true);
      }
    } else if (e.key === 'Tab' && props.selectOnTab && !e.shiftKey) {
      if (isOpen && isTyping && searchTerm.trim()) {
        const selected = highlightedIndex >= 0 ? filteredOptions[highlightedIndex] : filteredOptions.find(option => !option.disabled);
        if (selected && !selected.disabled) handleSelect(selected.value);
        else if (allowCustomInput) handleSelect(searchTerm.trim());
      }
      setIsOpen(false);
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
      }
      setIsOpen(false);
      setIsTyping(false);
      setSearchTerm('');
      setHighlightedIndex(-1);
    }
  };

  const isSelectedActive =
    (props.multiple && props.value.length > 0) ||
    (value !== undefined && value !== null && value !== '' && value !== 'ALL' && value !== emptyValue) ||
    (isTyping && searchTerm !== '');

  // Helper highlight search query
  const highlightMatch = (text: string, query: string) => {
    if (!query || !query.trim()) return text;
    const q = query.trim().toLowerCase();
    const index = text.toLowerCase().indexOf(q);
    if (index === -1) return text;
    const before = text.slice(0, index);
    const match = text.slice(index, index + q.length);
    const after = text.slice(index + q.length);
    return (
      <>
        {before}
        <span className="bg-amber-100 text-amber-900 font-extrabold px-0.5 rounded underline decoration-amber-500">
          {match}
        </span>
        {after}
      </>
    );
  };

  return (
    <div ref={containerRef} className={formControl
      ? `searchable-select-control searchable-select-form relative inline-flex min-w-0 max-w-full align-middle focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 ${disabled ? 'cursor-not-allowed opacity-60' : ''} ${className}`
      : `relative flex-1 ${className}`}>
      {/* Input box with select text typing & dropdown trigger */}
      <div
        title={props.title || displayLabel || placeholder}
        style={appearance === 'cell' ? { border: 0, borderRadius: 0, background: 'transparent', boxShadow: 'none', position: 'relative', height: 'auto', minHeight: 28 } : undefined}
        onClick={() => {
          if (!disabled && !inputRef.current?.matches(':disabled')) {
            updatePosition();
            if (!isOpen && appearance !== 'cell') {
              setIsOpen(true);
            }
            inputRef.current?.focus();
            inputRef.current?.select();
          }
        }}
        className={formControl ? 'flex w-full min-w-0 items-center' : `searchable-select-control ${appearance === 'cell' ? 'searchable-select-cell' : paddingClass} w-full ${heightClass} flex items-center justify-between border ${roundedClass}   ${bgClass} text-slate-800 transition-all ${
          disabled
            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
            : isOpen
            ? 'border-primary bg-white ring-2 ring-primary/20 shadow-xs cursor-text'
            : isSelectedActive
            ? 'border-primary/50 bg-white font-semibold text-slate-900 shadow-2xs hover:border-primary cursor-pointer'
            : 'border-slate-300 hover:border-slate-400 bg-white cursor-pointer'
        } ${inputClassName}`}
      >
        {icon ? (
          <div className="searchable-select-leading-icon shrink-0 mr-1.5 text-slate-400">{icon}</div>
        ) : null}

        {appearance === 'cell' && !focused && !isOpen && <span className="min-w-0 whitespace-pre-wrap break-words py-1 text-xs font-normal">{displayLabel || placeholder}</span>}
        <input
          id={props.inputId}
          aria-label={ariaLabel}
          role={formControl ? 'combobox' : undefined}
          aria-expanded={formControl ? isOpen : undefined}
          aria-controls={formControl && isOpen ? listboxId : undefined}
          aria-autocomplete={formControl ? 'list' : undefined}
          aria-activedescendant={formControl && isOpen && highlightedIndex >= 0 ? `${listboxId}-${highlightedIndex}` : undefined}
          data-filter-all={formControl && isDefaultEmptyValue && !isTyping && displayLabel.startsWith('Tất cả') ? true : undefined}
          required={props.required}
          autoComplete={formControl ? 'off' : undefined}
          ref={inputRef}
          type="text"
          style={appearance === 'cell' && !focused && !isOpen ? { position: 'absolute', inset: 0, opacity: 0 } : undefined}
          disabled={disabled}
          value={isTyping ? searchTerm : displayLabel}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onClick={(e) => {
            e.stopPropagation();
            if (!disabled) {
              updatePosition();
              if (!isOpen && appearance !== 'cell') setIsOpen(true);
              inputRef.current?.select();
            }
          }}
          onFocus={() => {
            setFocused(true);
            if (!disabled) {
              updatePosition();
              if (appearance !== 'cell') setIsOpen(true);
              inputRef.current?.select();
            }
          }}
          onBlur={() => {
            setFocused(false);
            if (formControl) {
              setIsOpen(false);
              setIsTyping(false);
              setSearchTerm('');
              setHighlightedIndex(-1);
              return;
            }
            setTimeout(() => {
              if (isTyping && !allowCustomInput) {
                setIsTyping(false);
                setSearchTerm('');
              }
            }, 200);
          }}
          placeholder={placeholder}
          title={props.title || displayLabel || placeholder}
          className={`min-w-0 w-full bg-transparent placeholder:text-slate-500 placeholder:font-normal focus:outline-none truncate ${formControl ? '[font:inherit] text-inherit' : 'text-xs font-semibold text-slate-800'} ${
            disabled ? 'cursor-not-allowed select-none' : 'cursor-text'
          }`}
        />

        {appearance !== 'cell' && <div className="flex items-center gap-1 shrink-0 ml-1">
          {isSelectedActive && !disabled && clearable && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={handleClear}
              className="p-0.5 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              title="Xóa lựa chọn / xóa text"
            >
              <X className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={isOpen ? 'Đóng danh sách' : 'Mở danh sách'}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (!disabled) {
                if (!isOpen) {
                  updatePosition();
                  setSearchTerm('');
                  setIsOpen(true);
                  inputRef.current?.focus();
                  inputRef.current?.select();
                } else {
                  setIsOpen(false);
                }
              }
            }}
            className="text-slate-400 hover:text-slate-700 cursor-pointer focus:outline-none transition-transform"
          >
            <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform duration-150 ${isOpen ? 'rotate-180 text-primary' : ''}`} />
          </button>
        </div>}
      </div>

      {/* Dropdown Options List rendered via Portal to escape table/overflow containers */}
      {isOpen && !disabled && typeof document !== 'undefined' && coords.width > 0 && createPortal(
        <div
          ref={dropdownRef}
          id={formControl ? listboxId : undefined}
          role={props.multiple || formControl ? 'listbox' : undefined}
          aria-label={formControl ? (ariaLabel ? `Lựa chọn ${ariaLabel}` : 'Danh sách lựa chọn') : props.multiple ? ariaLabel : undefined}
          aria-multiselectable={props.multiple || undefined}
          style={{
            position: 'fixed',
            left: coords.alignRight ? 'auto' : `${coords.left}px`,
            right: coords.alignRight ? `${coords.right}px` : 'auto',
            top: coords.placeUp ? 'auto' : `${coords.top}px`,
            bottom: coords.placeUp ? `${window.innerHeight - coords.top + 4}px` : 'auto',
            minWidth: formControl ? undefined : `${coords.minWidth}px`,
            maxWidth: formControl ? 'calc(100vw - 24px)' : `${coords.maxWidth}px`,
            width: formControl ? `${coords.width}px` : 'max-content',
            maxHeight: formControl ? Math.min(288, Math.max(0, (coords.placeUp ? coords.top : window.innerHeight - coords.top) - 12)) : undefined,
            zIndex: 9999,
          }}
          className="searchable-select-menu bg-white border border-slate-200 rounded-xl shadow-2xl p-1.5 space-y-1 max-h-72 overflow-y-auto overflow-x-hidden animate-in fade-in-50 duration-100 ease-out text-xs"
        >
          {/* Header gợi ý gõ text */}
          {isTyping && searchTerm.trim() !== '' && (
            <div className="px-3 py-1 bg-slate-50 rounded-lg text-[10.5px] text-slate-500 font-medium flex items-center justify-between border border-slate-100">
              <span>Đang lọc theo: <b className="text-primary font-bold">"{searchTerm}"</b></span>
              <span className="text-[10px] text-slate-400">({filteredOptions.length} kết quả)</span>
            </div>
          )}

          {/* Option to clear */}
          {clearable && <div
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSelect(emptyValue);
            }}
            onClick={() => handleSelect(emptyValue)}
            className="px-3 py-2 hover:bg-slate-100 cursor-pointer text-slate-500 italic text-xs rounded-lg transition-colors flex items-center justify-between"
          >
            <span className="whitespace-normal break-words font-medium">{effectiveEmptyLabel}</span>
            {(props.multiple ? !props.value.length : !value || value === 'ALL' || value === emptyValue) && (
              <span className="text-emerald-700 font-bold text-xs shrink-0 ml-2">✓</span>
            )}
          </div>}

          {filteredOptions.length === 0 && !onAddOption ? (
            <div className="px-3 py-4 text-center text-slate-400 italic text-xs">
              Không tìm thấy kết quả phù hợp với "{searchTerm}"
            </div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = selectedValues.includes(opt.value);
              const isHighlighted = idx === highlightedIndex;

              return (
                <div
                  key={opt.value || idx}
                  id={formControl ? `${listboxId}-${idx}` : undefined}
                  data-select-option
                  data-value={formControl ? opt.value : undefined}
                  role={props.multiple || formControl ? 'option' : undefined}
                  aria-selected={props.multiple || formControl ? isSelected : undefined}
                  onMouseDown={(e) => {
                    if (!opt.disabled) {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!props.multiple && !formControl) handleSelect(opt.value);
                    }
                  }}
                  onClick={() => { if (!opt.disabled) handleSelect(opt.value); }}
                  title={opt.title ?? opt.label}
                  aria-disabled={opt.disabled || undefined}
                  className={`group/opt-item px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between gap-2.5 ${
                    opt.disabled
                      ? 'bg-slate-50 text-slate-400 opacity-60 cursor-not-allowed'
                      : isHighlighted
                      ? 'bg-blue-50 text-blue-900 ring-1 ring-blue-300 cursor-pointer'
                      : 'hover:bg-emerald-50/90 hover:text-emerald-900 cursor-pointer'
                  } ${isSelected ? 'bg-emerald-50 font-bold text-emerald-800' : 'text-slate-700'}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-xs leading-relaxed whitespace-normal break-words font-medium">
                      {isTyping && searchTerm.trim() ? highlightMatch(opt.label, searchTerm) : opt.label}
                    </div>
                    {(opt.subLabel || opt.count !== undefined) && (
                      <div className="text-[11px] text-slate-500 mt-0.5 leading-normal whitespace-normal break-words font-normal">
                        {opt.subLabel
                          ? (isTyping && searchTerm.trim() ? highlightMatch(opt.subLabel, searchTerm) : opt.subLabel)
                          : `${opt.count} ${opt.countUnit || 'xe'}`}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isSelected && (
                      <span aria-hidden="true" className="text-emerald-700 font-bold text-xs shrink-0">
                        ✓
                      </span>
                    )}
                    {onDeleteOption && (
                      <button
                        type="button"
                        title={`Xóa "${opt.label}" khỏi danh sách`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onDeleteOption(opt.value, e);
                        }}
                        className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors opacity-70 group-hover/opt-item:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Option to automatically add typed text if not found */}
          {onAddOption &&
            isTyping &&
            searchTerm.trim() !== '' &&
            !normalizedOptions.some(
              (opt) =>
                opt.value.toLowerCase() === searchTerm.trim().toLowerCase() ||
                opt.label.toLowerCase() === searchTerm.trim().toLowerCase()
            ) && (
              <div
                onClick={() => {
                  const newTerm = searchTerm.trim();
                  onAddOption(newTerm);
                  handleSelect(newTerm);
                }}
                className="px-3 py-2 hover:bg-emerald-100/90 hover:text-emerald-900 cursor-pointer text-xs rounded-lg transition-colors flex items-center gap-2 text-emerald-700 font-bold border-t border-dashed border-emerald-200 mt-1"
              >
                <Plus className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="truncate">Thêm "{searchTerm.trim()}" vào danh sách gợi ý</span>
              </div>
            )}
        </div>,
        document.body
      )}
    </div>
  );
};
