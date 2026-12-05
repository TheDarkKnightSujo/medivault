export function printPacketOnWeb(html: string, isCurrent: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.title = 'Appointment packet for printing';
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0';
    let timeout = window.setTimeout(() => {
      frame.remove();
      reject(new Error('Could not load the appointment packet for printing.'));
    }, 10000);
    function cleanup() {
      window.clearTimeout(timeout);
      frame.remove();
    }
    frame.onload = () => {
      if (!isCurrent()) {
        cleanup();
        resolve();
        return;
      }
      const packet = frame.contentWindow;
      if (!packet) {
        cleanup();
        reject(new Error('The browser could not open the appointment packet.'));
        return;
      }
      try {
        window.clearTimeout(timeout);
        timeout = window.setTimeout(cleanup, 120000);
        packet.addEventListener('afterprint', cleanup, { once: true });
        packet.focus();
        packet.print();
        resolve();
      } catch {
        cleanup();
        reject(new Error('The browser could not print the appointment packet.'));
      }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}
