import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import NotFoundPage from './NotFoundPage'

function renderAt(path) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <NotFoundPage />
      </MemoryRouter>
    </HelmetProvider>,
  )
}

describe('NotFoundPage', () => {
  it('says the page was not found and shows the address', () => {
    renderAt('/no-such-page')
    expect(screen.getByRole('heading', { name: /page not found/i })).toBeInTheDocument()
    expect(screen.getByText('/no-such-page')).toBeInTheDocument()
  })

  it('offers the main sections', () => {
    renderAt('/x')
    expect(screen.getByRole('link', { name: /home/i })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: /fatwas/i })).toHaveAttribute('href', '/darul-ifta')
    expect(screen.getByRole('link', { name: /courses/i })).toHaveAttribute('href', '/short-courses')
  })
})
