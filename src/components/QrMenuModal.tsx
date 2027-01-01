import { useMemo } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconCopy, IconDownload } from './Icons';
import { getPublicMenuUrl } from '../data/publicMenu.ts';
import { copyPlainText } from '../utils/clipboard.ts';
import { generateQrSvg } from '../utils/qr.ts';

interface QrMenuModalProps {
  open: boolean;
  businessName: string;
  onClose: () => void;
  onOpenCurator?: () => void;
  onNotify: (message: string, tone?: 'success' | 'warn' | 'danger' | 'neutral') => void;
}

export function QrMenuModal({
  open,
  businessName,
  onClose,
  onOpenCurator,
  onNotify,
}: QrMenuModalProps) {
  const menuUrl = useMemo(() => getPublicMenuUrl(), []);
  const qr = useMemo(() => generateQrSvg(menuUrl), [menuUrl]);

  const handleCopyLink = async () => {
    const ok = await copyPlainText(menuUrl);
    onNotify(ok ? 'Enlace del menú copiado.' : 'No se pudo copiar el enlace.', ok ? 'success' : 'warn');
  };

  const handleDownloadSvg = () => {
    const blob = new Blob([qr.svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'menu-qr-play-cafe.svg';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onNotify('QR descargado listo para imprimir.', 'success');
  };

  const handlePrintPoster = () => {
    const win = window.open('', '_blank', 'width=560,height=720');
    if (!win) {
      onNotify('Permite ventanas emergentes para imprimir.', 'warn');
      return;
    }
    const doc = win.document;
    doc.title = `QR Menú · ${businessName}`;

    const style = doc.createElement('style');
    style.textContent =
      'body{font-family:system-ui,sans-serif;text-align:center;padding:48px 24px;color:#111;}' +
      'h1{font-size:32px;margin:0 0 8px;}' +
      'p{font-size:16px;color:#555;margin:0 0 28px;}' +
      '.qr{width:320px;height:320px;margin:0 auto 24px;}' +
      'small{color:#777;word-break:break-all;}';
    doc.head.replaceChildren(style);

    const heading = doc.createElement('h1');
    heading.textContent = businessName;

    const subtitle = doc.createElement('p');
    subtitle.textContent = 'Escanea para ver nuestro menú en vivo';

    const qrBox = doc.createElement('div');
    qrBox.className = 'qr';
    const parsedSvg = new DOMParser().parseFromString(qr.svgMarkup, 'image/svg+xml').documentElement;
    qrBox.appendChild(doc.importNode(parsedSvg, true));

    const urlLabel = doc.createElement('small');
    urlLabel.textContent = menuUrl;

    doc.body.replaceChildren(heading, subtitle, qrBox, urlLabel);
    win.focus();
    setTimeout(() => win.print(), 150);
  };

  return (
    <BottomSheet open={open} title="QR del Menú" onClose={onClose} id="qr-menu-modal">
      <div className="form-stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        <div
          style={{
            background: '#ffffff',
            padding: 16,
            borderRadius: 16,
            width: 'min(290px, 78vw)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
          }}
          dangerouslySetInnerHTML={{ __html: qr.svgMarkup }}
        />

        <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
          <strong>{businessName}</strong>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 3 }}>
            {menuUrl}
          </div>
        </div>

        <div className="form-row-2" style={{ width: '100%' }}>
          <button type="button" id="btn-copy-qr-link" className="btn btn-secondary" onClick={handleCopyLink}>
            <IconCopy size={16} />
            <span>Copiar enlace</span>
          </button>
          <button type="button" id="btn-download-qr-svg" className="btn btn-secondary" onClick={handleDownloadSvg}>
            <IconDownload size={16} />
            <span>Descargar QR</span>
          </button>
        </div>

        <div className="form-row-2" style={{ width: '100%' }}>
          <button type="button" id="btn-print-qr-poster" className="btn btn-primary" onClick={handlePrintPoster}>
            Imprimir cartel
          </button>
          <a
            href={menuUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-lagoon"
            style={{ textDecoration: 'none' }}
          >
            Ver menú
          </a>
        </div>

        {onOpenCurator && (
          <button
            type="button"
            id="btn-qr-open-curator"
            className="btn btn-ghost btn-block"
            onClick={onOpenCurator}
          >
            Editar qué se muestra en el menú QR
          </button>
        )}
      </div>
    </BottomSheet>
  );
}
