import React from 'react';
import { Outlet } from 'react-router-dom';
import { OrganizerNavbar } from './OrganizerNavbar';

interface OrganizerLayoutProps {
  children?: React.ReactNode;
}

export const OrganizerLayout: React.FC<OrganizerLayoutProps> = ({ children }) => {
  return (
    <div className="min-h-screen flex flex-col bg-[#06090E] text-[#E2E8F0] selection:bg-[#FF5A36] selection:text-white font-sans antialiased">
      <OrganizerNavbar />
      <main className="flex-1 w-full">
        {children || <Outlet />}
      </main>
    </div>
  );
};

export default OrganizerLayout;
