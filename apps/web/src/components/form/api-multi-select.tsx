import { useState, useCallback, useId, useMemo } from "react";
import { Check, ChevronsUpDown, ExternalLink, Loader2, Plus, X } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { useQuery } from "@tanstack/react-query";

import { cn } from "@/lib/utils";
import { interpolate, inputSurfaceClassName } from "@/lib/utils-ext";
import { useT } from "@/i18n";
import { appError } from "@/lib/appError";
import { renderError } from "@/lib/apiErrors";
import { storedReferenceIds, useReferenceRecords } from "@/hooks/useReferenceRecords";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export interface APIMultiSelectProps<T> {
  searchUrl?: string;
  idUrl?: string;
  fetcher?: (query?: string) => Promise<T[]>;
  recordFetcher?: (value: string) => Promise<T | null>;
  getRecords?: ((data: unknown) => T[]) | string;
  renderItem: ((option: T) => React.ReactNode) | string;
  getRecordId: ((option: T) => string) | string;
  renderListItem?: ((option: T) => React.ReactNode) | string;
  listItemClassName?: string;
  notFound?: React.ReactNode;
  loadingSkeleton?: React.ReactNode;
  value: string[];
  onChange: (value: string[]) => void;
  onBlur?: () => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  width?: string | number;
  className?: string;
  noResultsMessage?: string;
  id?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  recordUrl?: string;
  recordLabel?: string;
  addUrl?: string;
  addLabel?: string;
}

function recordHref(recordUrl: string | undefined, id: string): string | undefined {
  if (!recordUrl || !id) return undefined;
  const encoded = encodeURIComponent(id);
  return recordUrl.includes("${id}") ? interpolate(recordUrl, { id: encoded }) : recordUrl;
}

export function APIMultiSelect<T>({
  searchUrl,
  idUrl,
  fetcher,
  recordFetcher,
  getRecords,
  renderItem: renderItemProp,
  getRecordId: getRecordIdProp,
  renderListItem: renderListItemProp,
  listItemClassName = "flex items-center gap-2 text-left",
  notFound,
  loadingSkeleton,
  label,
  placeholder,
  value,
  onChange,
  onBlur,
  disabled = false,
  width = "100%",
  className,
  noResultsMessage,
  id,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  recordUrl,
  recordLabel,
  addUrl,
  addLabel,
}: APIMultiSelectProps<T>) {
  const t = useT();
  const placeholderText = placeholder ?? t("Select...");
  const reactId = useId();
  const triggerId = id ?? `${reactId}-trigger`;
  const [listboxId, setListboxId] = useState<string>();
  const listboxRef = useCallback((node: HTMLDivElement | null) => {
    setListboxId(node?.id);
  }, []);
  const getRecordId = useMemo(() =>
    typeof getRecordIdProp === "string"
      ? (option: T) => interpolate(getRecordIdProp, option as Record<string, unknown>)
      : getRecordIdProp,
    [getRecordIdProp]
  );

  const renderItem = useMemo(() =>
    typeof renderItemProp === "string"
      ? (option: T) => interpolate(renderItemProp, option as Record<string, unknown>)
      : renderItemProp,
    [renderItemProp]
  );

  const renderListItem = useMemo(() => {
    if (renderListItemProp == null) return undefined;
    return typeof renderListItemProp === "string"
      ? (option: T) => interpolate(renderListItemProp, option as Record<string, unknown>)
      : renderListItemProp;
  }, [renderListItemProp]);

  const resolvedGetRecords = useMemo(() => {
    if (getRecords == null) return undefined;
    if (typeof getRecords === "string") {
      const key = getRecords;
      return (data: unknown) => {
        const val = (data as Record<string, unknown>)?.[key];
        return Array.isArray(val) ? val as T[] : [] as T[];
      };
    }
    return getRecords;
  }, [getRecords]);

  const ids = storedReferenceIds(value);
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm, 300);

  const effectiveFetcher = useCallback(
    async (query?: string): Promise<T[]> => {
      if (fetcher) return fetcher(query);
      if (searchUrl) {
        let url: string;
        if (query) {
          url = searchUrl.replace("${query}", encodeURIComponent(query));
        } else {
          url = searchUrl
            .replace(/([?&])[^?&]*\$\{[^}]*\}[^&]*/g, "$1")
            .replace(/[?&]$/, "")
            .replace(/\?&/, "?");
        }
        const res = await fetch(url);
        if (!res.ok) throw appError({ message: "Search failed ({status})", values: { status: res.status } });
        const data = await res.json();
        return resolvedGetRecords ? resolvedGetRecords(data) : data;
      }
      return [];
    },
    [fetcher, searchUrl, resolvedGetRecords]
  );

  const {
    data: options = [],
    isLoading: loading,
    error: queryError,
  } = useQuery({
    queryKey: [searchUrl, debouncedSearchTerm, open],
    queryFn: () => effectiveFetcher(debouncedSearchTerm || undefined),
    enabled: open,
    staleTime: 30_000,
  });

  const { records: fetchedRecords, loading: labelsLoading } = useReferenceRecords<T>(ids, {
    idUrl,
    recordFetcher,
    getRecords,
  });

  const recordFor = useCallback(
    (idValue: string): T | null => {
      const fromOptions = options.find((option) => String(getRecordId(option)) === idValue);
      if (fromOptions) return fromOptions;
      const index = ids.indexOf(idValue);
      return (index >= 0 ? fetchedRecords[index] : null) ?? null;
    },
    [options, getRecordId, ids, fetchedRecords],
  );

  const error = queryError ? (queryError instanceof Error ? renderError(queryError, t).message : t("Failed to fetch options")) : null;

  const handleToggle = useCallback(
    (currentValue: string) => {
      const matchedOption = options.find(
        (option) => getRecordId(option).toLowerCase() === currentValue.toLowerCase()
      );
      const originalValue = matchedOption ? getRecordId(matchedOption) : currentValue;
      const selected = ids.some((idValue) => idValue.toLowerCase() === String(originalValue).toLowerCase());
      const next = selected
        ? ids.filter((idValue) => idValue.toLowerCase() !== String(originalValue).toLowerCase())
        : [...ids, originalValue];
      onChange(next);
    },
    [ids, onChange, options, getRecordId]
  );

  const handleRemove = useCallback(
    (idValue: string) => {
      onChange(ids.filter((item) => item !== idValue));
      document.getElementById(triggerId)?.focus();
    },
    [ids, onChange, triggerId]
  );

  const showAddAction = !!addUrl && !!addLabel;
  const waitingForLabels =
    ids.length > 0 && labelsLoading && ids.some((idValue) => recordFor(idValue) == null);
  const selectedSummary = ids
    .map((idValue) => {
      const record = recordFor(idValue);
      return record ? String(renderItem(record)) : idValue;
    })
    .join(", ");

  return (
    <Popover
      open={open}
      onOpenChange={(isOpen) => {
        setOpen(isOpen);
        if (!isOpen) onBlur?.();
      }}
    >
      <div
        className={cn(
          "group/combobox relative flex min-h-8 w-full flex-wrap items-center gap-1 px-2 py-1",
          inputSurfaceClassName,
          "rounded-2xl border",
          disabled && "opacity-50 cursor-not-allowed",
        )}
        style={{ width }}
      >
        {waitingForLabels
          ? (
              <div role="status" aria-label={t("Loading...")} className="flex flex-wrap items-center gap-1">
                {ids.map((idValue) => (
                  <Skeleton key={idValue} className="h-5 w-16 rounded-2xl" />
                ))}
              </div>
            )
          : ids.map((idValue) => {
              const record = recordFor(idValue);
              const chipLabel = record ? renderItem(record) : idValue;
              const chipText = String(chipLabel);
              const openHref = recordHref(recordUrl, idValue);
              return (
                <Badge key={idValue} variant="secondary" className="max-w-full gap-0.5 pr-0.5">
                  {openHref ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <a
                            href={openHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t("Open {field} in a new tab", { field: recordLabel || label })}
                            className="inline-flex min-w-0 items-center gap-0.5 rounded-sm px-0.5 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                          />
                        }
                      >
                        <span className="min-w-0 truncate">{chipLabel}</span>
                        <ExternalLink aria-hidden="true" />
                      </TooltipTrigger>
                      <TooltipContent>{t("Open {field} in a new tab", { field: recordLabel || label })}</TooltipContent>
                    </Tooltip>
                  ) : (
                    <span className="min-w-0 truncate px-0.5">{chipLabel}</span>
                  )}
                  {!disabled && (
                    <button
                      type="button"
                      aria-label={t("Remove {label}", { label: chipText })}
                      className="flex size-4 shrink-0 items-center justify-center rounded-sm opacity-60 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleRemove(idValue);
                      }}
                    >
                      <X aria-hidden="true" />
                    </button>
                  )}
                </Badge>
              );
            })}
        <PopoverTrigger
          render={
            <Button
              id={triggerId}
              variant="ghost"
              role="combobox"
              aria-expanded={open}
              aria-controls={open ? listboxId : undefined}
              aria-haspopup="listbox"
              aria-labelledby={ariaLabelledBy ? `${ariaLabelledBy} ${triggerId}` : undefined}
              aria-describedby={ariaDescribedBy}
              aria-invalid={ariaInvalid}
              onBlur={() => {
                if (!open) onBlur?.();
              }}
              data-field-surface=""
              className={cn(
                "h-6 min-w-8 flex-1 cursor-pointer justify-between border-0 bg-transparent px-1 font-normal shadow-none hover:bg-transparent dark:hover:bg-transparent",
                disabled && "cursor-not-allowed",
              )}
              disabled={disabled}
            />
          }
        >
          <span className={cn("truncate text-muted-foreground", ids.length > 0 && "sr-only")}>
            {ids.length === 0 && !waitingForLabels ? placeholderText : selectedSummary}
          </span>
          {!disabled && <ChevronsUpDown className="ml-auto shrink-0 text-foreground opacity-50" />}
        </PopoverTrigger>
      </div>
      <PopoverContent className={cn("p-0 w-[var(--anchor-width)]", className)}>
        <Command shouldFilter={false}>
          <div className="relative border-b w-full">
            <CommandInput
              placeholder={t("Search {label}...", { label })}
              value={searchTerm}
              onValueChange={setSearchTerm}
            />
            {loading && options.length > 0 && (
              <div
                role="status"
                aria-label={t("Loading...")}
                className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center"
              >
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              </div>
            )}
          </div>
          <CommandList ref={listboxRef}>
            {error && (
              <div role="alert" className="p-4 text-center text-destructive">
                {error}
              </div>
            )}
            {loading && options.length === 0 && (
              loadingSkeleton || <DefaultLoadingSkeleton />
            )}
            {!loading && !error && options.length === 0 && (
              notFound || <CommandEmpty>{noResultsMessage ?? t("No {label} found.", { label })}</CommandEmpty>
            )}
            <CommandGroup>
              {options.map((option) => {
                const optionId = String(getRecordId(option));
                const isSelected = ids.some((idValue) => idValue.toLowerCase() === optionId.toLowerCase());
                return (
                  <CommandItem
                    key={optionId}
                    value={optionId}
                    onSelect={handleToggle}
                    className="cursor-pointer"
                  >
                    <Check
                      className={cn(
                        "mr-2 size-4 shrink-0 text-foreground",
                        isSelected ? "opacity-100" : "opacity-0"
                      )}
                    />
                    <div className={listItemClassName}>{(renderListItem ?? renderItem)(option)}</div>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
          {showAddAction && (
            <div className="border-t p-1">
              <a
                href={addUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-7 items-center gap-2 rounded-xl px-2 py-1.5 text-sm outline-hidden hover:bg-muted focus-visible:bg-muted"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                }}
              >
                <Plus aria-hidden="true" className="size-4 shrink-0" />
                {addLabel}
              </a>
            </div>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function DefaultLoadingSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-label={t("Loading...")} className="p-2">
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex w-full items-center gap-2 px-2 py-1.5">
          <Skeleton className="h-6 w-6 rounded-full" />
          <div className="flex flex-1 flex-col gap-1">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-2.5 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}
