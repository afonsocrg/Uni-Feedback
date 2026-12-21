import { Button } from '@uni-feedback/ui'
import { extractPerkCode } from '@uni-feedback/utils'
import type QrScanner from 'qr-scanner'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  analytics,
  captureError,
  type PerkScannerFailure
} from '~/utils/analytics'

function failureReason(error: unknown): PerkScannerFailure {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'no_camera'
    case 'NotReadableError':
    case 'AbortError':
      return 'in_use'
    default:
      return 'other'
  }
}

/**
 * The camera, reading QR codes until it finds one of ours. Mounting it turns
 * the camera on, so mount it on a button press (the permission prompt then has
 * a context). The library is loaded here, only when a partner scans.
 */
export function PerkScanner({
  onCode,
  onFailed,
  onStop
}: {
  onCode: (code: string) => void
  onFailed: (reason: PerkScannerFailure) => void
  onStop: () => void
}) {
  const { t } = useTranslation('perks')
  const videoRef = useRef<HTMLVideoElement>(null)
  const [started, setStarted] = useState(false)
  const [notACode, setNotACode] = useState(false)
  // The latest callbacks, so a parent render doesn't restart the camera
  const callbacks = useRef({ onCode, onFailed })
  useEffect(() => {
    callbacks.current = { onCode, onFailed }
  })

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    let closed = false
    let found = false
    let scanner: QrScanner | undefined
    let stream: MediaStream | undefined

    const start = async () => {
      // Missing on plain HTTP and in some in-app browsers
      if (!navigator.mediaDevices?.getUserMedia) {
        analytics.perks.scannerFailed({ reason: 'unsupported' })
        callbacks.current.onFailed('unsupported')
        return
      }
      try {
        // Opened here and not by the library, which hides why it failed
        const [{ default: Scanner }, opened] = await Promise.all([
          import('qr-scanner'),
          navigator.mediaDevices
            .getUserMedia({ video: { facingMode: 'environment' } })
            .then((opened) => {
              stream = opened
              if (closed) stopStream(opened)
              return opened
            })
        ])
        if (closed) return
        video.srcObject = opened
        scanner = new Scanner(
          video,
          ({ data }) => {
            if (closed || found) return
            const code = extractPerkCode(data)
            if (!code) {
              setNotACode(true)
              return
            }
            found = true
            callbacks.current.onCode(code)
          },
          {
            returnDetailedScanResult: true,
            preferredCamera: 'environment',
            calculateScanRegion: visibleSquare
          }
        )
        await scanner.start()
        if (closed) return
        setStarted(true)
        analytics.perks.scannerStarted()
      } catch (error) {
        if (stream) stopStream(stream)
        if (closed) return
        const reason = failureReason(error)
        if (reason === 'other') captureError(error)
        analytics.perks.scannerFailed({ reason })
        callbacks.current.onFailed(reason)
      }
    }
    void start()

    return () => {
      closed = true
      scanner?.destroy()
      if (stream) stopStream(stream)
    }
  }, [])

  return (
    <div className="space-y-3">
      <video
        ref={videoRef}
        muted
        playsInline
        className="aspect-square w-full rounded-xl bg-muted object-cover"
      />
      <p role="status" className="text-center text-muted-foreground">
        {!started
          ? t('validate.scan_starting')
          : notACode
            ? t('validate.scan_not_a_code')
            : t('validate.scan_aim')}
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full text-base"
        onClick={onStop}
      >
        {t('validate.scan_stop')}
      </Button>
    </div>
  )
}

/**
 * Read the whole square the page shows (the video is cropped to it). The
 * library's default is its middle two thirds, so a QR filling the picture, as
 * people hold it, was never read.
 */
function visibleSquare(video: HTMLVideoElement): QrScanner.ScanRegion {
  const size = Math.min(video.videoWidth, video.videoHeight)
  const scaled = Math.min(size, 600)
  return {
    x: Math.round((video.videoWidth - size) / 2),
    y: Math.round((video.videoHeight - size) / 2),
    width: size,
    height: size,
    downScaledWidth: scaled,
    downScaledHeight: scaled
  }
}

function stopStream(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop()
}
