package main

import (
	"context"
	"fmt"
	"github.com/NanmingTech/Termove/protocols/sessionhost/gitwork"
	"io"
	"os"
)

func main() {
	body, e := io.ReadAll(io.LimitReader(os.Stdin, (1<<20)+1))
	if e != nil {
		os.Exit(1)
	}
	fmt.Fprint(os.Stdout, gitwork.JSON(context.Background(), string(body)))
}
