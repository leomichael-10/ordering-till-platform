import { RememberScreen } from '../../../components/app/RememberScreen'
import { businessAppMetadata } from '../../../lib/businessApp'

export const generateMetadata = businessAppMetadata

export default function StaffScreenLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <RememberScreen />
      {children}
    </>
  )
}
