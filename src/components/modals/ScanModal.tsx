import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, ScanBarcode, Upload, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { compressImageToDataUrl } from '../../lib/utils';

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<{ rawValue: string }[]>;
}

export function ScanModal() {
  const { scanOpen, setScanOpen, handleScannedBarcode, products, store } = useApp();
  const [manualCode, setManualCode] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [extractingPhoto, setExtractingPhoto] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (scanOpen) {
      setManualCode('');
      setCameraError(null);
      window.setTimeout(() => inputRef.current?.focus(), 100);
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [scanOpen]);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setCameraError('Camera access unavailable. Use a barcode scanner, type digits, or upload a photo.');
      setCameraActive(false);
    }
  }

  useEffect(() => {
    if (!cameraActive || !videoRef.current) return;
    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
      }
    ).BarcodeDetector;
    if (!DetectorCtor) return;

    let cancelled = false;
    const detector = new DetectorCtor({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
    });

    const tick = async () => {
      if (cancelled || !videoRef.current) return;
      try {
        const results = await detector.detect(videoRef.current);
        if (results.length > 0 && results[0].rawValue) {
          stopCamera();
          handleScannedBarcode(results[0].rawValue);
          return;
        }
      } catch {
        // ignore transient frame errors
      }
      if (!cancelled) {
        window.setTimeout(tick, 350);
      }
    };
    const timer = window.setTimeout(tick, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cameraActive, handleScannedBarcode]);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtractingPhoto(true);
    setCameraError(null);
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
        handleScannedBarcode(data.barcode);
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

  if (!scanOpen) return null;

  const quickSamples = products.slice(0, 3);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Scan barcode"
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden animate-merchant-in"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <ScanBarcode className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584]" />
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Scan barcode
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

        <div className="p-5 space-y-4">
          {cameraActive ? (
            <div className="relative rounded-xl overflow-hidden bg-black aspect-[4/3]">
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
              <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-24 border border-white/70 rounded-lg pointer-events-none" />
              <button
                type="button"
                onClick={stopCamera}
                className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-black/70 text-white text-xs font-medium"
              >
                Stop camera
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={startCamera}
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-neutral-200 dark:border-neutral-700 py-5 px-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 transition-colors"
              >
                <Camera className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584]" />
                <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  Live camera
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
              if (manualCode.trim()) handleScannedBarcode(manualCode);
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
                    onClick={() => handleScannedBarcode(p.barcode)}
                    className="text-xs font-mono px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 truncate max-w-[200px]"
                  >
                    {p.barcode}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
