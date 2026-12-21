import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, Loader2, ScanBarcode, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { DEFAULT_CATEGORIES, DEFAULT_SIZES } from '../../lib/constants';
import { addDaysISO, compressImageToDataUrl, formatShortDate } from '../../lib/utils';

export function AddScreen() {
  const {
    firebaseUser,
    store,
    products,
    fridges,
    addPrefill,
    clearAddPrefill,
    addProduct,
    openProduct,
    navigate,
    setScanOpen,
    notify,
  } = useApp();

  const categories = store?.categories?.length ? store.categories : DEFAULT_CATEGORIES;
  const sizes = store?.sizes?.length ? store.sizes : DEFAULT_SIZES;

  const [photoUrl, setPhotoUrl] = useState('');
  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [sizeChoice, setSizeChoice] = useState(sizes[0] || '500ml');
  const [customSize, setCustomSize] = useState('');
  const [categoryChoice, setCategoryChoice] = useState(categories[0] || 'Dairy');
  const [customCategory, setCustomCategory] = useState('');
  const [supplier, setSupplier] = useState('');
  const [quantity, setQuantity] = useState('12');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [price, setPrice] = useState('');
  const [expiryDate, setExpiryDate] = useState(addDaysISO(7));
  const [planogramFridge, setPlanogramFridge] = useState('');
  const [planogramRow, setPlanogramRow] = useState('');
  const [planogramCol, setPlanogramCol] = useState('');

  const [extracting, setExtracting] = useState(false);
  const [extractStatus, setExtractStatus] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);

  const duplicateProduct = useMemo(() => {
    const bc = barcode.trim().toLowerCase();
    if (!bc) return null;
    return products.find((p) => p.barcode.trim().toLowerCase() === bc) || null;
  }, [barcode, products]);

  const selectedFridge = useMemo(
    () => fridges.find((f) => f.id === planogramFridge) || null,
    [fridges, planogramFridge]
  );

  const occupiedSlotProduct = useMemo(() => {
    if (!planogramFridge || !planogramRow || !planogramCol) return null;
    return (
      products.find(
        (p) =>
          p.planogram_fridge === planogramFridge &&
          p.planogram_row === planogramRow &&
          p.planogram_col === planogramCol
      ) || null
    );
  }, [planogramCol, planogramFridge, planogramRow, products]);

  useEffect(() => {
    if (!addPrefill) return;
    if (addPrefill.barcode) setBarcode(addPrefill.barcode);
    if (addPrefill.name) setName(addPrefill.name);
    if (addPrefill.supplier) setSupplier(addPrefill.supplier);
    if (addPrefill.price) setPrice(String(addPrefill.price.toFixed(2)));
    if (addPrefill.expiry_date) setExpiryDate(addPrefill.expiry_date);
    if (addPrefill.category) {
      if (categories.includes(addPrefill.category)) {
        setCategoryChoice(addPrefill.category);
      } else {
        setCategoryChoice('__other__');
        setCustomCategory(addPrefill.category);
      }
    }
    if (addPrefill.size) {
      if (sizes.includes(addPrefill.size)) {
        setSizeChoice(addPrefill.size);
      } else {
        setSizeChoice('__other__');
        setCustomSize(addPrefill.size);
      }
    }
    clearAddPrefill();
  }, [addPrefill, categories, clearAddPrefill, sizes]);

  async function handleLabelPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtracting(true);
    setExtractStatus('Reading label photo...');
    setFormError(null);
    const startedAt = Date.now();
    try {
      if (!firebaseUser) {
        throw new Error('Sign in with your verified Google shop account to run photo label extraction.');
      }
      const idToken = await firebaseUser.getIdToken();
      const { dataUrl, fullBase64, mimeType } = await compressImageToDataUrl(file, 420, 0.72);
      setPhotoUrl(dataUrl);

      const res = await fetch('/api/extract-label', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageBase64: fullBase64,
          mimeType,
          categories,
          sizes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not read label details.');
      }

      if (data.name) setName(data.name);
      if (data.barcode) setBarcode(data.barcode);
      if (data.supplier) setSupplier(data.supplier);
      if (data.price > 0) setPrice(Number(data.price).toFixed(2));
      if (data.expiry_date) setExpiryDate(data.expiry_date);

      if (data.size) {
        const matchedSize = sizes.find((s) => s.toLowerCase() === String(data.size).toLowerCase());
        if (matchedSize) {
          setSizeChoice(matchedSize);
          setCustomSize('');
        } else {
          setSizeChoice('__other__');
          setCustomSize(data.size);
        }
      }
      if (data.category) {
        const matchedCat = categories.find(
          (c) => c.toLowerCase() === String(data.category).toLowerCase()
        );
        if (matchedCat) {
          setCategoryChoice(matchedCat);
          setCustomCategory('');
        } else {
          setCategoryChoice('__other__');
          setCustomCategory(data.category);
        }
      }

      const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
      setExtractStatus(`Filled from photo in ${secs}s. Double-check the expiry date before saving.`);
      notify('Label fields filled — please verify expiry date.', 'success');
    } catch (err) {
      setExtractStatus(null);
      setFormError(err instanceof Error ? err.message : 'Label reading failed. Fill fields manually.');
    } finally {
      setExtracting(false);
      e.target.value = '';
    }
  }

  async function saveEntry(addAnother: boolean) {
    setFormError(null);
    const trimmedName = name.trim();
    const qtyNum = Number(quantity);
    const threshNum = Number(lowStockThreshold);
    if (!trimmedName) {
      setFormError('Product name is required.');
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum < 0) {
      setFormError('Enter a valid quantity (0 or more).');
      return;
    }
    if (!Number.isFinite(threshNum) || threshNum < 0) {
      setFormError('Enter a valid low-stock threshold (0 or more).');
      return;
    }
    if (!expiryDate) {
      setFormError('Expiry date is required.');
      return;
    }

    const finalCategory = categoryChoice === '__other__' ? customCategory.trim() || 'Other' : categoryChoice;
    const finalSize = sizeChoice === '__other__' ? customSize.trim() || 'Unit' : sizeChoice;
    const hasCompleteSlot = Boolean(planogramFridge && planogramRow && planogramCol);

    setSaving(true);
    try {
      await addProduct({
        name: trimmedName,
        barcode: barcode.trim(),
        size: finalSize,
        category: finalCategory,
        supplier: supplier.trim(),
        quantity: Math.round(qtyNum),
        low_stock_threshold: Math.round(threshNum),
        price: Math.max(0, Number(price) || 0),
        expiry_date: expiryDate,
        photo_url: photoUrl,
        ...(hasCompleteSlot
          ? {
              planogram_fridge: planogramFridge,
              planogram_row: planogramRow,
              planogram_col: planogramCol,
            }
          : {}),
      });
      if (addAnother) {
        setName('');
        setBarcode('');
        setPhotoUrl('');
        setPrice('');
        setQuantity('12');
        setPlanogramRow('');
        setPlanogramCol('');
        setExtractStatus(null);
        window.setTimeout(() => nameRef.current?.focus(), 0);
      } else {
        navigate('stock');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save product.');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void saveEntry(false);
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5 animate-merchant-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Snap the label to auto-fill or scan a barcode
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Add product
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setScanOpen(true)}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <ScanBarcode className="w-4 h-4" />
            Scan
          </button>
          <button
            type="button"
            disabled={extracting}
            onClick={() => fileRef.current?.click()}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {extracting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
            {extracting ? 'Reading...' : 'Photo'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleLabelPhoto}
            className="hidden"
          />
        </div>
      </div>

      {extractStatus && (
        <div className="rounded-xl border border-[#0e6f4e]/30 dark:border-[#2bb584]/30 bg-[#e7f3ee]/70 dark:bg-[#132b23]/70 px-4 py-3 text-sm text-[#0e6f4e] dark:text-[#2bb584]">
          {extractStatus}
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          {formError}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5 space-y-5"
      >
        {/* Photo preview */}
        {photoUrl && (
          <div className="flex items-center gap-4 pb-4 border-b border-neutral-100 dark:border-neutral-800">
            <img
              src={photoUrl}
              alt="Captured product label"
              className="w-20 h-20 rounded-xl object-cover border border-neutral-200 dark:border-neutral-700"
            />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                Label photo attached
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Saved as the product thumbnail in Stock.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPhotoUrl('')}
              aria-label="Remove photo"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="add-name" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Product name *
            </label>
            <input
              ref={nameRef}
              id="add-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Clover Full Cream Fresh Milk"
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
            />
          </div>

          <div>
            <label htmlFor="add-barcode" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Barcode
            </label>
            <input
              id="add-barcode"
              type="text"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="e.g. 6001299001123"
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
            />
            {duplicateProduct && (
              <div className="mt-2 rounded-lg border border-orange-300 dark:border-orange-800/70 bg-orange-50 dark:bg-orange-950/35 px-3 py-2 text-xs text-orange-900 dark:text-orange-200 flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <span className="font-semibold">Barcode already exists:</span>{' '}
                    <span className="truncate">{duplicateProduct.name}</span>
                    <div className="text-orange-700 dark:text-orange-300 mt-0.5 tabular-nums">
                      {duplicateProduct.quantity} units · exp {formatShortDate(duplicateProduct.expiry_date)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openProduct(duplicateProduct.id, 'merge')}
                  className="text-xs font-semibold text-orange-900 dark:text-orange-100 underline whitespace-nowrap shrink-0"
                >
                  Merge stock
                </button>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="add-supplier" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Supplier
            </label>
            <input
              id="add-supplier"
              type="text"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="e.g. Clover SA"
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
            />
          </div>

          <div>
            <label htmlFor="add-category" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Category
            </label>
            <select
              id="add-category"
              value={categoryChoice}
              onChange={(e) => setCategoryChoice(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value="__other__">Other...</option>
            </select>
            {categoryChoice === '__other__' && (
              <input
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Type custom category"
                className="w-full h-10 mt-2 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
              />
            )}
          </div>

          <div>
            <label htmlFor="add-size" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Size
            </label>
            <select
              id="add-size"
              value={sizeChoice}
              onChange={(e) => setSizeChoice(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
            >
              {sizes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              <option value="__other__">Other...</option>
            </select>
            {sizeChoice === '__other__' && (
              <input
                type="text"
                value={customSize}
                onChange={(e) => setCustomSize(e.target.value)}
                placeholder="Type custom size (e.g. 750ml)"
                className="w-full h-10 mt-2 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
              />
            )}
          </div>

          <div>
            <label htmlFor="add-qty" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Quantity (units) *
            </label>
            <input
              id="add-qty"
              type="number"
              required
              min="0"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="add-price" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Price (ZAR)
            </label>
            <input
              id="add-price"
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="0.00"
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="add-expiry" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Expiry date * (always editable before save)
            </label>
            <input
              id="add-expiry"
              type="date"
              required
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="add-low-stock" className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Low-stock alert threshold
            </label>
            <input
              id="add-low-stock"
              type="number"
              min="0"
              max="10000"
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
            />
          </div>

          {/* Optional Planogram fridge placement */}
          <div className="sm:col-span-2 pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-3">
            <p className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              Fridge slot placement (optional)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={planogramFridge}
                aria-label="Select fridge for placement"
                onChange={(e) => {
                  setPlanogramFridge(e.target.value);
                  setPlanogramRow('');
                  setPlanogramCol('');
                }}
                className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
              >
                <option value="">No slot assigned</option>
                {fridges.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>

              <select
                value={planogramRow}
                disabled={!selectedFridge}
                aria-label="Select shelf row size"
                onChange={(e) => setPlanogramRow(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm disabled:opacity-50"
              >
                <option value="">Row / Size...</option>
                {selectedFridge?.sizes.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={planogramCol}
                disabled={!selectedFridge}
                aria-label="Select shelf column type"
                onChange={(e) => setPlanogramCol(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm disabled:opacity-50"
              >
                <option value="">Column / Type...</option>
                {selectedFridge?.types.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            {occupiedSlotProduct && (
              <p className="text-xs text-orange-700 dark:text-orange-400">
                Slot currently holds {occupiedSlotProduct.name}. Saving will move it to unplaced stock.
              </p>
            )}
          </div>
        </div>

        {/* Actions: Cancel, Save & add another, and Save (primary) */}
        <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => navigate('stock')}
            className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || extracting}
            onClick={() => void saveEntry(true)}
            className="h-10 px-4 rounded-lg border border-[#0e6f4e]/40 dark:border-[#2bb584]/40 bg-[#e7f3ee]/60 dark:bg-[#132b23]/60 text-sm font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:bg-[#e7f3ee] dark:hover:bg-[#132b23] transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            Save &amp; add another
          </button>
          <button
            type="submit"
            disabled={saving || extracting}
            className="h-10 px-5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium transition-colors disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
}
