import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarcodeFormat,
  BrowserMultiFormatReader,
  type IScannerControls,
} from '@zxing/browser';
import {
  CalendarPlus,
  Camera,
  Check,
  Flashlight,
  FlashlightOff,
  GitMerge,
  Loader2,
  PackagePlus,
  RefreshCw,
  ScanBarcode,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { FRIDGES } from '../../lib/constants';
import {
  addDaysISO,
  compressImageToDataUrl,
  daysLeftFromExpiry,
  expiryTier,
  formatDaysLeft,
  formatShortDate,
  formatZAR,
  playTone,
  todayISO,
} from '../../lib/utils';
import { ProductVisual } from '../ui/ProductVisual';

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<{ rawValue: string }[]>;
}

interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

interface MediaTrackCapabilitiesWithTorch extends MediaTrackCapabilities {
  torch?: boolean;
}

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];
const ZXING_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
];

function createZxingReader(): BrowserMultiFormatReader {
  const reader = new BrowserMultiFormatReader();
  reader.possibleFormats = ZXING_FORMATS;
  return reader;
}

export function ScanModal() {
  const {
    scanOpen,
    setScanOpen,
    products,
    store,
    updateProduct,
    openProduct,
    openAddWithPrefill,
  } = useApp();

  const [manualCode, setManualCode] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [streamVersion, setStreamVersion] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [extractingPhoto, setExtractingPhoto] = useState(false);
  const [usedCameraLast, setUsedCameraLast] = useState(false);

  // Camera hardware controls
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  // Lookup & quick expiry logging state
  const [scannedBarcode, setScannedBarcode] = useState<string | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [quickExpiry, setQuickExpiry] = useState('');
  const [quickQty, setQuickQty] = useState('');
  const [newItemExpiry, setNewItemExpiry] = useState('');
  const [savingExpiry, setSavingExpiry] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [recentScans, setRecentScans] = useState<string[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingControlsRef = useRef<IScannerControls | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const matchedProducts = useMemo(() => {
    if (!scannedBarcode) return [];
    const normalized = scannedBarcode.trim();
    return products
      .filter((p) => p.barcode && p.barcode.trim() === normalized)
      .sort((a, b) => daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date));
  }, [products, scannedBarcode]);

  const activeMatch = useMemo(() => {
    if (matchedProducts.length === 0) return null;
    if (selectedMatchId) {
      const found = matchedProducts.find((p) => p.id === selectedMatchId);
      if (found) return found;
    }
    return matchedProducts[0];
  }, [matchedProducts, selectedMatchId]);

  const stopCamera = useCallback(() => {
    if (zxingControlsRef.current) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // ignore stop errors
      }
      zxingControlsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  const handleBarcodeDetected = useCallback(
    (rawCode: string, fromCamera = false) => {
      const code = rawCode.trim();
      if (!code) return;
      const now = Date.now();
      if (
        fromCamera &&
        lastScanRef.current.code === code &&
        now - lastScanRef.current.at < 1500
      ) {
        return;
      }
      lastScanRef.current = { code, at: now };

      if (fromCamera) {
        setUsedCameraLast(true);
        stopCamera();
      }

      playTone('scan', store?.settings.sound ?? 'on');
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(55);
        } catch {
          // ignore haptic failures
        }
      }

      setCameraError(null);
      setSavedBanner(null);
      setScannedBarcode(code);
      setManualCode('');
      setNewItemExpiry('');
      setRecentScans((prev) => [code, ...prev.filter((c) => c !== code)].slice(0, 4));

      const matches = products
        .filter((p) => p.barcode && p.barcode.trim() === code)
        .sort((a, b) => daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date));

      if (matches.length > 0) {
        setSelectedMatchId(matches[0].id);
        setQuickExpiry(matches[0].expiry_date || todayISO());
        setQuickQty(String(matches[0].quantity));
      } else {
        setSelectedMatchId(null);
        setQuickExpiry('');
        setQuickQty('');
      }
    },
    [products, stopCamera, store?.settings.sound]
  );

  // Sync inline expiry/qty inputs if user switches between multiple batches of same barcode
  useEffect(() => {
    if (!activeMatch) return;
    setQuickExpiry(activeMatch.expiry_date || todayISO());
    setQuickQty(String(activeMatch.quantity));
    setSavedBanner(null);
  }, [activeMatch?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset modal state on open/close
  useEffect(() => {
    if (scanOpen) {
      setManualCode('');
      setCameraError(null);
      setScannedBarcode(null);
      setSelectedMatchId(null);
      setSavedBanner(null);
      setNewItemExpiry('');
      setUsedCameraLast(false);
      lastScanRef.current = { code: '', at: 0 };
      window.setTimeout(() => inputRef.current?.focus(), 100);
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [scanOpen, stopCamera]);

  const startCamera = useCallback(
    async (deviceId?: string | null) => {
      setCameraError(null);
      setScannedBarcode(null);
      setSavedBanner(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(
          'Live camera is not available in this browser. Upload a barcode photo or type the digits below.'
        );
        return;
      }

      stopCamera();
      setCameraStarting(true);

      try {
        const videoConstraints: MediaTrackConstraints = deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        streamRef.current = stream;

        // Inspect torch support and available cameras
        const track = stream.getVideoTracks()[0];
        if (track) {
          const settings = track.getSettings?.();
          if (settings?.deviceId) {
            setSelectedDeviceId(settings.deviceId);
          }
          const caps = (track.getCapabilities?.() || {}) as MediaTrackCapabilitiesWithTorch;
          setTorchSupported(Boolean(caps.torch));
        }

        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
        } catch {
          // enumerateDevices optional
        }

        setCameraStarting(false);
        setCameraActive(true);
        setStreamVersion((v) => v + 1);
      } catch (err) {
        setCameraStarting(false);
        setCameraActive(false);
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser settings, or upload a photo below.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'No camera was found on this device. Upload a barcode photo or enter digits manually.'
          );
        } else {
          setCameraError(
            'Could not start live camera. Use a handheld scanner, type digits, or upload a photo.'
          );
        }
      }
    },
    [stopCamera]
  );

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  }, [torchOn]);

  const switchCamera = useCallback(() => {
    if (videoDevices.length < 2) return;
    const idx = videoDevices.findIndex((d) => d.deviceId === selectedDeviceId);
    const nextDevice = videoDevices[(idx + 1) % videoDevices.length];
    if (nextDevice) {
      void startCamera(nextDevice.deviceId);
    }
  }, [selectedDeviceId, startCamera, videoDevices]);

  // Attach MediaStream to mounted <video> and run BarcodeDetector (with ZXing fallback)
  useEffect(() => {
    if (!cameraActive || !streamRef.current || !videoRef.current) return;

    let cancelled = false;
    let pollTimer: number | undefined;
    const videoEl = videoRef.current;
    const stream = streamRef.current;

    videoEl.srcObject = stream;
    void videoEl.play().catch(() => {
      // autoplay might wait for ready state
    });

    const startZxingFallback = async () => {
      if (cancelled) return;
      try {
        const reader = createZxingReader();
        const controls = await reader.decodeFromStream(stream, videoEl, (result) => {
          if (cancelled || !result) return;
          const text = result.getText();
          if (text) {
            handleBarcodeDetected(text, true);
          }
        });
        if (cancelled) {
          controls.stop();
        } else {
          zxingControlsRef.current = controls;
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            'Unable to decode live video on this browser. Try uploading a barcode photo instead.'
          );
        }
      }
    };

    const runDecoder = async () => {
      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector?: BarcodeDetectorCtor;
        }
      ).BarcodeDetector;

      if (!DetectorCtor) {
        await startZxingFallback();
        return;
      }

      let detector: BarcodeDetectorLike | null = null;
      try {
        let formats = NATIVE_FORMATS;
        if (typeof DetectorCtor.getSupportedFormats === 'function') {
          const supported = await DetectorCtor.getSupportedFormats();
          const overlap = NATIVE_FORMATS.filter((f) => supported.includes(f));
          if (overlap.length > 0) {
            formats = overlap;
          }
        }
        detector = new DetectorCtor({ formats });
      } catch {
        detector = null;
      }

      if (!detector) {
        await startZxingFallback();
        return;
      }

      let nativeFailureCount = 0;
      const tick = async () => {
        if (cancelled || !videoRef.current || !detector) return;
        if (videoRef.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          try {
            const results = await detector.detect(videoRef.current);
            nativeFailureCount = 0;
            if (results.length > 0 && results[0].rawValue) {
              handleBarcodeDetected(results[0].rawValue, true);
              return;
            }
          } catch {
            nativeFailureCount += 1;
            if (nativeFailureCount >= 3) {
              await startZxingFallback();
              return;
            }
          }
        }
        if (!cancelled) {
          pollTimer = window.setTimeout(tick, 240);
        }
      };

      pollTimer = window.setTimeout(tick, 260);
    };

    void runDecoder();

    return () => {
      cancelled = true;
      if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer);
      }
      if (zxingControlsRef.current) {
        try {
          zxingControlsRef.current.stop();
        } catch {
          // ignore
        }
        zxingControlsRef.current = null;
      }
    };
  }, [cameraActive, streamVersion, handleBarcodeDetected]);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtractingPhoto(true);
    setCameraError(null);
    setUsedCameraLast(false);

    // 1. Try instant local barcode decoding first (works offline)
    const objectUrl = URL.createObjectURL(file);
    try {
      const reader = createZxingReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      const text = result.getText();
      if (text) {
        URL.revokeObjectURL(objectUrl);
        setExtractingPhoto(false);
        e.target.value = '';
        handleBarcodeDetected(text, false);
        return;
      }
    } catch {
      // Fall through to OCR extraction endpoint
    } finally {
      URL.revokeObjectURL(objectUrl);
    }

    // 2. Fallback to server-side label OCR for angled/low-light photos
    try {
      const { fullBase64, mimeType } = await compressImageToDataUrl(file, 480, 0.72);
      const res = await fetch('/api/extract-label', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: fullBase64,
          mimeType,
          categories: store?.categories || [],
          sizes: store?.sizes || [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not read barcode from photo.');
      }
      if (data.barcode) {
        handleBarcodeDetected(data.barcode, false);
      } else {
        setCameraError('No barcode digits detected in that photo. Enter them manually below.');
      }
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Photo scan failed.');
    } finally {
      setExtractingPhoto(false);
      e.target.value = '';
    }
  }

  async function handleSaveQuickExpiry(e: React.FormEvent) {
    e.preventDefault();
    if (!activeMatch || !quickExpiry) return;
    setSavingExpiry(true);
    try {
      const nextQty = Math.max(0, Number(quickQty));
      const qtyChanged = Number.isFinite(nextQty) && nextQty !== activeMatch.quantity;
      const reason = qtyChanged
        ? `Scanned expiry update for "${activeMatch.name}" (${formatShortDate(quickExpiry)}, qty ${nextQty})`
        : `Scanned expiry date for "${activeMatch.name}" → ${formatShortDate(quickExpiry)}`;

      await updateProduct(
        activeMatch.id,
        {
          expiry_date: quickExpiry,
          ...(qtyChanged ? { quantity: nextQty } : {}),
        },
        reason
      );
      setSavedBanner(`Saved ${formatShortDate(quickExpiry)}${qtyChanged ? ` · ${nextQty} units` : ''}`);
    } finally {
      setSavingExpiry(false);
    }
  }

  function handleScanNext() {
    setScannedBarcode(null);
    setSelectedMatchId(null);
    setSavedBanner(null);
    setCameraError(null);
    if (usedCameraLast) {
      void startCamera(selectedDeviceId);
    } else {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }

  if (!scanOpen) return null;

  const quickSamples = products.slice(0, 3);
  const fridgeObj = activeMatch
    ? FRIDGES.find((f) => f.id === activeMatch.planogram_fridge)
    : undefined;
  const matchDays = activeMatch ? daysLeftFromExpiry(activeMatch.expiry_date) : 999;
  const matchTier = expiryTier(matchDays);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Scan barcode"
        className="w-full sm:max-w-md max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden animate-merchant-in"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <ScanBarcode className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584]" />
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {scannedBarcode ? 'Barcode result' : 'Scan barcode'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setScanOpen(false)}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            aria-label="Close scanner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {scannedBarcode ? (
            activeMatch ? (
              <div className="space-y-4">
                {matchedProducts.length > 1 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      {matchedProducts.length} batches share barcode{' '}
                      <span className="font-mono tabular-nums">{scannedBarcode}</span>
                    </p>
                    <div className="grid grid-cols-1 gap-1.5">
                      {matchedProducts.map((batch) => {
                        const isSelected = batch.id === activeMatch.id;
                        const bDays = daysLeftFromExpiry(batch.expiry_date);
                        return (
                          <button
                            key={batch.id}
                            type="button"
                            onClick={() => setSelectedMatchId(batch.id)}
                            className={`flex items-center justify-between px-3 py-2 rounded-lg border text-left text-xs transition-colors ${
                              isSelected
                                ? 'border-[#0e6f4e] dark:border-[#2bb584] bg-[#0e6f4e]/6 dark:bg-[#2bb584]/10 text-neutral-900 dark:text-neutral-100'
                                : 'border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800/60'
                            }`}
                          >
                            <span className="font-medium truncate">
                              {formatShortDate(batch.expiry_date)} · {batch.quantity} units
                            </span>
                            <span className="font-mono tabular-nums shrink-0 ml-2">
                              {formatDaysLeft(bDays)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Match summary card */}
                <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#0d1110]/70 p-3.5">
                  <div className="flex items-start gap-3">
                    <ProductVisual
                      name={activeMatch.name}
                      category={activeMatch.category}
                      photoUrl={activeMatch.photo_url}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 leading-snug">
                        {activeMatch.name}
                      </p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 font-mono tabular-nums">
                        {activeMatch.barcode} · {activeMatch.size || 'Standard'}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                        <span className="text-neutral-700 dark:text-neutral-300 font-medium">
                          {activeMatch.quantity} units
                        </span>
                        <span className="text-neutral-500 dark:text-neutral-400">
                          {formatZAR(activeMatch.price)}
                        </span>
                        <span
                          className={
                            matchTier === 'urgent'
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : matchTier === 'warning'
                                ? 'text-orange-600 dark:text-orange-400 font-semibold'
                                : 'text-[#0e6f4e] dark:text-[#2bb584] font-medium'
                          }
                        >
                          {formatDaysLeft(matchDays)}
                        </span>
                      </div>
                      {fridgeObj && (
                        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                          {fridgeObj.name} ({activeMatch.planogram_row} × {activeMatch.planogram_col})
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline quick expiry logger */}
                <form onSubmit={handleSaveQuickExpiry} className="space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    <CalendarPlus className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
                    <span>Log expiry date</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2">
                      <label htmlFor="scan-expiry-input" className="sr-only">
                        Expiry date
                      </label>
                      <input
                        id="scan-expiry-input"
                        type="date"
                        required
                        value={quickExpiry}
                        onChange={(e) => {
                          setQuickExpiry(e.target.value);
                          setSavedBanner(null);
                        }}
                        className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm text-neutral-900 dark:text-neutral-100 tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="scan-qty-input" className="sr-only">
                        Quantity
                      </label>
                      <input
                        id="scan-qty-input"
                        type="number"
                        min="0"
                        value={quickQty}
                        onChange={(e) => {
                          setQuickQty(e.target.value);
                          setSavedBanner(null);
                        }}
                        aria-label="Quantity in stock"
                        placeholder="Qty"
                        className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm text-neutral-900 dark:text-neutral-100 tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      ['Today', todayISO()],
                      ['+3d', addDaysISO(3)],
                      ['+7d', addDaysISO(7)],
                      ['+14d', addDaysISO(14)],
                    ].map(([label, iso]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          setQuickExpiry(iso);
                          setSavedBanner(null);
                        }}
                        className={`h-8 rounded-md border text-xs font-medium tabular-nums transition-colors ${
                          quickExpiry === iso
                            ? 'border-[#0e6f4e] dark:border-[#2bb584] bg-[#0e6f4e]/8 dark:bg-[#2bb584]/15 text-[#0e6f4e] dark:text-[#2bb584]'
                            : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {savedBanner && (
                    <div className="flex items-center gap-2 rounded-lg bg-[#0e6f4e]/10 dark:bg-[#2bb584]/15 px-3 py-2 text-xs font-medium text-[#0e6f4e] dark:text-[#2bb584]">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{savedBanner}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingExpiry || !quickExpiry}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium transition-colors disabled:opacity-60"
                  >
                    {savingExpiry ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4" />
                    )}
                    {savingExpiry ? 'Saving...' : 'Save expiry date'}
                  </button>
                </form>

                {/* Secondary actions */}
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => {
                      const id = activeMatch.id;
                      setScanOpen(false);
                      openProduct(id, 'merge');
                    }}
                    className="h-10 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    Merge
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = activeMatch.id;
                      setScanOpen(false);
                      openProduct(id, 'view');
                    }}
                    className="h-10 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={handleScanNext}
                    className="h-10 inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
                  >
                    <ScanBarcode className="w-3.5 h-3.5" />
                    Scan next
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#0d1110]/70 p-4 space-y-1.5">
                  <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    Not in stock yet
                  </p>
                  <p className="font-mono text-lg font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums tracking-tight">
                    {scannedBarcode}
                  </p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Add this barcode to your chilled stock list and optionally capture its expiry date now.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="new-barcode-expiry"
                    className="block text-xs font-medium text-neutral-600 dark:text-neutral-400"
                  >
                    Initial expiry date (optional)
                  </label>
                  <input
                    id="new-barcode-expiry"
                    type="date"
                    value={newItemExpiry}
                    onChange={(e) => setNewItemExpiry(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm text-neutral-900 dark:text-neutral-100 tabular-nums"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const code = scannedBarcode;
                    const expiry = newItemExpiry || undefined;
                    setScanOpen(false);
                    openAddWithPrefill({ barcode: code, expiry_date: expiry });
                  }}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium transition-colors"
                >
                  <PackagePlus className="w-4 h-4" />
                  Add new item with barcode
                </button>

                <button
                  type="button"
                  onClick={handleScanNext}
                  className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
                >
                  <ScanBarcode className="w-3.5 h-3.5" />
                  Scan another barcode
                </button>
              </div>
            )
          ) : (
            <>
              {cameraActive ? (
                <div className="relative rounded-xl overflow-hidden bg-black aspect-[4/3]">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="w-full h-full object-cover"
                  />
                  {/* Aim reticle with corner brackets */}
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="relative w-[76%] h-24 rounded-lg border border-white/40 overflow-hidden shadow-[0_0_0_9999px_rgba(0,0,0,0.34)]">
                      <span className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-[#2bb584]" />
                      <span className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-[#2bb584]" />
                      <span className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-[#2bb584]" />
                      <span className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-[#2bb584]" />
                      <div className="absolute inset-x-2 top-1/2 h-[2px] bg-[#2bb584] shadow-[0_0_8px_#2bb584] animate-scan-line" />
                    </div>
                  </div>
                  <p className="absolute top-2.5 inset-x-0 text-center text-[11px] font-medium text-white/90 drop-shadow-sm pointer-events-none">
                    Align barcode inside frame
                  </p>
                  <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {torchSupported && (
                        <button
                          type="button"
                          onClick={toggleTorch}
                          aria-label={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-black/70 text-white hover:bg-black/85 transition-colors"
                        >
                          {torchOn ? (
                            <FlashlightOff className="w-4 h-4 text-[#2bb584]" />
                          ) : (
                            <Flashlight className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      {videoDevices.length > 1 && (
                        <button
                          type="button"
                          onClick={switchCamera}
                          aria-label="Switch camera"
                          className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-black/70 text-white text-xs font-medium hover:bg-black/85 transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Switch
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="h-8 px-3 rounded-lg bg-black/75 text-white text-xs font-medium hover:bg-black/90 transition-colors"
                    >
                      Stop camera
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => void startCamera(selectedDeviceId)}
                    disabled={cameraStarting}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-neutral-200 dark:border-neutral-700 py-5 px-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 transition-colors disabled:opacity-60"
                  >
                    {cameraStarting ? (
                      <Loader2 className="w-5 h-5 animate-spin text-[#0e6f4e] dark:text-[#2bb584]" />
                    ) : (
                      <Camera className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584]" />
                    )}
                    <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      {cameraStarting ? 'Starting...' : 'Live camera'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={extractingPhoto}
                    className="flex flex-col items-center justify-center gap-2 rounded-xl border border-neutral-200 dark:border-neutral-700 py-5 px-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 transition-colors disabled:opacity-60"
                  >
                    {extractingPhoto ? (
                      <Loader2 className="w-5 h-5 animate-spin text-[#0e6f4e] dark:text-[#2bb584]" />
                    ) : (
                      <Upload className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584]" />
                    )}
                    <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      {extractingPhoto ? 'Reading...' : 'Photo barcode'}
                    </span>
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </div>
              )}

              {cameraError && (
                <p className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/30 rounded-lg px-3 py-2">
                  {cameraError}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualCode.trim()) handleBarcodeDetected(manualCode, false);
                }}
                className="space-y-2.5"
              >
                <label
                  htmlFor="barcode-manual-input"
                  className="block text-xs font-medium text-neutral-600 dark:text-neutral-400"
                >
                  Type or use a handheld scanner
                </label>
                <div className="flex gap-2">
                  <input
                    ref={inputRef}
                    id="barcode-manual-input"
                    type="text"
                    inputMode="numeric"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="e.g. 6001299001123"
                    className="flex-1 h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm text-neutral-900 dark:text-neutral-100 tabular-nums"
                  />
                  <button
                    type="submit"
                    className="h-11 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
                  >
                    Look up
                  </button>
                </div>
              </form>

              {recentScans.length > 0 && (
                <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-2">
                    Recent scans
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {recentScans.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => handleBarcodeDetected(code, false)}
                        className="text-xs font-mono px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 tabular-nums"
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {quickSamples.length > 0 && (
                <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-2">
                    Test with an existing shelf barcode
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {quickSamples.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleBarcodeDetected(p.barcode, false)}
                        className="text-xs font-mono px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 truncate max-w-[200px] tabular-nums"
                      >
                        {p.barcode}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
