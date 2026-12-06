// Minimal SMTP sink for tests (plain SMTP, no TLS). Records each received message.
import net from 'node:net'

export function startMockSmtp(port, { rejectAuth = false } = {}) {
  const messages = []
  const server = net.createServer((socket) => {
    let data = false
    let current = { from: '', to: [], body: '' }
    socket.write('220 mock-smtp ready\r\n')
    let buffer = ''
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      let index
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        if (data) {
          if (line === '.') { data = false; messages.push(current); current = { from: '', to: [], body: '' }; socket.write('250 2.0.0 queued as MOCK\r\n') }
          else current.body += `${line}\n`
          continue
        }
        const cmd = line.toUpperCase()
        if (cmd.startsWith('EHLO')) socket.write('250-mock-smtp\r\n250-AUTH PLAIN LOGIN\r\n250 OK\r\n')
        else if (cmd.startsWith('HELO')) socket.write('250 mock-smtp\r\n')
        else if (cmd.startsWith('AUTH')) socket.write(rejectAuth ? '535 5.7.8 Authentication failed\r\n' : '235 2.7.0 Authentication successful\r\n')
        else if (cmd.startsWith('MAIL FROM')) { current.from = line.slice(10); socket.write('250 OK\r\n') }
        else if (cmd.startsWith('RCPT TO')) { current.to.push(line.slice(8)); socket.write('250 OK\r\n') }
        else if (cmd === 'DATA') { data = true; socket.write('354 End data with <CR><LF>.<CR><LF>\r\n') }
        else if (cmd === 'QUIT') { socket.write('221 Bye\r\n'); socket.end() }
        else if (cmd === 'RSET' || cmd === 'NOOP') socket.write('250 OK\r\n')
        else socket.write('502 Command not implemented\r\n')
      }
    })
    socket.on('error', () => {})
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ messages, close: () => new Promise((r) => server.close(r)) })))
}
