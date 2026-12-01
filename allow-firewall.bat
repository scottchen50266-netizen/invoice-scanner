@echo off
rem Run this file ONCE as Administrator (right-click > Run as administrator)
rem It allows phones to connect to port 8000 on this PC.
netsh advfirewall firewall delete rule name="InvoiceScanner 8000" >nul 2>&1
netsh advfirewall firewall add rule name="InvoiceScanner 8000" dir=in action=allow protocol=TCP localport=8000
echo.
echo Done. To remove later:  netsh advfirewall firewall delete rule name="InvoiceScanner 8000"
pause
