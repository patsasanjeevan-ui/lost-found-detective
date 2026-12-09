import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function QrCodeSvg({ value, size = 128 }) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return () => {
        active = false;
      };
    }

    QRCode.toDataURL(String(value), {
      width: size,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) return null;

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={`QR Pickup Code for ${value}`}
      style={{
        borderRadius: 10,
        border: '1px solid var(--border)',
        background: '#ffffff',
        padding: 4,
      }}
    />
  );
}
