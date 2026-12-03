// src/components/__tests__/PasswordInput.test.jsx
import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

import PasswordInput from '../PasswordInput';
import AuthGateway from '../AuthGateway';

describe('Accessible PasswordInput Show/Hide Toggle', () => {
  it('toggles between password and text without submitting parent form and resets on submit or route change', () => {
    const onSubmit = vi.fn((e) => e.preventDefault());

    function Harness({ routeKey }) {
      const [val, setVal] = useState('SuperSecret123');
      return (
        <form onSubmit={onSubmit}>
          <PasswordInput
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder="Enter password"
            resetTrigger={routeKey}
          />
          <button type="submit">Submit</button>
        </form>
      );
    }

    const { rerender } = render(<Harness routeKey="signin" />);
    const input = screen.getByPlaceholderText('Enter password');
    const toggleBtn = screen.getByRole('button', { name: 'Show password' });

    expect(input).toHaveAttribute('type', 'password');
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

    // Click toggle -> reveals password without submitting form
    fireEvent.click(toggleBtn);
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(onSubmit).not.toHaveBeenCalled();

    // Form submit automatically resets visibility to hidden
    fireEvent.submit(input.closest('form'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(input).toHaveAttribute('type', 'password');

    // Reveal again, then change route/resetTrigger -> resets to hidden
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input).toHaveAttribute('type', 'text');
    rerender(<Harness routeKey="signup" />);
    expect(input).toHaveAttribute('type', 'password');
  });

  it('renders Show/Hide password toggle on AuthGateway login and registration forms', () => {
    render(<AuthGateway onAuthSuccess={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Request Access/i }));
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument();
  });
});
