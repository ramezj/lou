//go:build windows

package claudecode

import (
	"os/exec"
	"strconv"
	"syscall"
)

// createNoWindow stops a console window from flashing up for the child,
// since lou is a GUI app.
const createNoWindow = 0x08000000

func configureProc(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
}

// killTree kills the process and everything it started (claude spawns
// shells, MCP servers, ...). taskkill /T walks the tree for us.
func killTree(cmd *exec.Cmd) error {
	if cmd.Process == nil {
		return nil
	}
	k := exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
	configureProc(k)
	if err := k.Run(); err != nil {
		return cmd.Process.Kill()
	}
	return nil
}
