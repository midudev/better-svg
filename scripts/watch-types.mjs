import { watch } from 'node:fs'

function check() {
  console.log('Starting compilation in watch mode...')
  const result = Bun.spawnSync(['bun', 'check', '--no-script', '--no-pretty'], {
    stdout: 'inherit',
    stderr: 'inherit'
  })
  console.log(
    `Found ${result.success ? '0 errors' : '1 or more errors'}. Watching for file changes.`
  )
}

let timer
function schedule() {
  clearTimeout(timer)
  timer = setTimeout(check, 100)
}
watch('src', { recursive: true }, schedule)
watch('tsconfig.json', schedule)
check()
