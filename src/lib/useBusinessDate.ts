import { useEffect, useState } from "react"
import { getBusinessDate } from "./dailyRegister"

export function useBusinessDate() {
  const [date, setDate] = useState(() => getBusinessDate())
  useEffect(() => {
    const refresh = () => setDate(getBusinessDate())
    const timer = window.setInterval(refresh, 1000)
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [])
  return date
}
